import { afterEach, describe, expect, it } from 'vitest';
import {
  attachSuggestionMessage,
  castSuggestionVote,
  createSuggestion,
  decideSuggestion,
  getSuggestion,
  getSuggestionByMessage,
  getSuggestionConfiguration,
  getSuggestionVoteCounts,
  listSuggestionHistory,
  openDatabase,
  updateSuggestionConfiguration
} from '../src/database/index.js';
import { suggestionCommand, suggestCommand, isSuggestionStaff } from '../src/commands/suggestions.js';
import { createSuggestionEmbed, createSuggestionVoteComponents } from '../src/suggestions/handler.js';

describe('persistent suggestions', () => {
  let database: ReturnType<typeof openDatabase> | undefined;

  afterEach(() => {
    if (database?.open) database.close();
    database = undefined;
  });

  it('migrates to version 9 and persists configuration, suggestion and post association', () => {
    database = openDatabase(':memory:');
    expect(database.pragma('user_version', { simple: true })).toBe(9);
    updateSuggestionConfiguration(database, 'guild-one', {
      channelId: 'ideas-channel',
      staffRoleId: 'staff-role',
      anonymous: true
    });
    const suggestionId = createSuggestion(database, {
      guildId: 'guild-one',
      channelId: 'ideas-channel',
      authorUserId: 'member-one',
      anonymous: true,
      content: 'Add a community calendar.'
    });

    expect(getSuggestionConfiguration(database, 'guild-one')).toEqual({
      guildId: 'guild-one',
      channelId: 'ideas-channel',
      staffRoleId: 'staff-role',
      anonymous: true
    });
    expect(attachSuggestionMessage(database, suggestionId, 'message-one')).toBe(true);
    expect(getSuggestionByMessage(database, 'guild-one', 'ideas-channel', 'message-one')).toMatchObject({
      id: suggestionId,
      author_user_id: 'member-one',
      anonymous: 1,
      content: 'Add a community calendar.',
      status: 'pending'
    });
    expect(getSuggestionByMessage(database, 'guild-two', 'ideas-channel', 'message-one')).toBeUndefined();
  });

  it('keeps one vote per user, records vote changes, and closes voting after a decision', () => {
    database = openDatabase(':memory:');
    const suggestionId = createSuggestion(database, {
      guildId: 'guild',
      channelId: 'channel',
      authorUserId: 'author',
      anonymous: false,
      content: 'Offer a monthly game night.'
    });

    expect(castSuggestionVote(database, suggestionId, 'voter', 'up')).toBe('created');
    expect(castSuggestionVote(database, suggestionId, 'voter', 'up')).toBe('unchanged');
    expect(castSuggestionVote(database, suggestionId, 'voter', 'down')).toBe('changed');
    expect(getSuggestionVoteCounts(database, suggestionId)).toEqual({ up: 0, down: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM suggestion_votes WHERE suggestion_id = ?')
      .get(suggestionId)).toMatchObject({ count: 1 });
    expect(decideSuggestion(database, suggestionId, 'other-guild', 'staff', 'approved', '')).toBe(false);
    expect(decideSuggestion(database, suggestionId, 'guild', 'staff', 'approved', 'Great idea.')).toBe(true);
    expect(castSuggestionVote(database, suggestionId, 'another-voter', 'up')).toBe('closed');
    expect(decideSuggestion(database, suggestionId, 'guild', 'staff-two', 'rejected', 'No.')).toBe(false);
    expect(getSuggestion(database, suggestionId)).toMatchObject({
      status: 'approved',
      moderator_user_id: 'staff',
      decision_reason: 'Great idea.',
      decided_at: expect.any(String)
    });
    expect(listSuggestionHistory(database, suggestionId).map(event => event.action)).toEqual([
      'created',
      'vote_up',
      'vote_down',
      'approved'
    ]);
  });

  it('enforces staff-role authorization with only owner and Manage Server bypasses', () => {
    expect(isSuggestionStaff({
      isGuildOwner: false,
      hasManageGuild: false,
      configuredRoleId: 'reviewers',
      memberRoleIds: ['members', 'reviewers']
    })).toBe(true);
    expect(isSuggestionStaff({
      isGuildOwner: false,
      hasManageGuild: false,
      configuredRoleId: 'reviewers',
      memberRoleIds: ['members']
    })).toBe(false);
    expect(isSuggestionStaff({
      isGuildOwner: true,
      hasManageGuild: false,
      configuredRoleId: 'reviewers',
      memberRoleIds: []
    })).toBe(true);
    expect(isSuggestionStaff({
      isGuildOwner: false,
      hasManageGuild: true,
      configuredRoleId: null,
      memberRoleIds: []
    })).toBe(true);
    expect(isSuggestionStaff({
      isGuildOwner: false,
      hasManageGuild: false,
      configuredRoleId: null,
      memberRoleIds: []
    })).toBe(false);
  });

  it('renders anonymous posts without the retained author ID and registers the expected slash commands', () => {
    database = openDatabase(':memory:');
    const suggestionId = createSuggestion(database, {
      guildId: 'guild',
      channelId: 'channel',
      authorUserId: 'private-author-id',
      anonymous: true,
      content: 'A test suggestion.'
    });
    const suggestion = getSuggestion(database, suggestionId)!;
    const rendered = createSuggestionEmbed(suggestion).toJSON();
    expect(JSON.stringify(rendered)).not.toContain('private-author-id');
    expect(JSON.stringify(rendered)).toContain('Anonymous');
    expect(createSuggestionVoteComponents(suggestionId, { up: 2, down: 1 })).toHaveLength(1);

    expect(suggestCommand.data.toJSON().name).toBe('suggest');
    expect(suggestionCommand.data.toJSON().options?.map(option => option.name)).toEqual([
      'setup', 'config', 'approve', 'reject', 'status'
    ]);
  });
});
