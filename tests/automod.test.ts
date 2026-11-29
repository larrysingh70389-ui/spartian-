import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiscordAPIError, type ChatInputCommandInteraction, type Message } from 'discord.js';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getAutoModSettings,
  listAutoModExemptions,
  listWarnings,
  openDatabase,
  setAutoModExemption,
  updateAutoModSettings
} from '../src/database/index.js';
import {
  AutoModActionGuard,
  countMessageMentions,
  detectContentRule,
  detectFilteredLink,
  exceedsCapsThreshold,
  exceedsMentionThreshold,
  messageIsExempt,
  SpamTracker,
  containsProhibitedWord
} from '../src/automod/detector.js';
import { handleAutoModMessage } from '../src/automod/handler.js';
import { parseDomainList, parseProhibitedWords } from '../src/automod/validation.js';
import { automodCommand } from '../src/commands/automod.js';

let database: Database.Database | undefined;
let temporaryDirectory: string | undefined;
let databasePath: string | undefined;

function openTestDatabase(): Database.Database {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-automod-'));
  databasePath = join(temporaryDirectory, 'spartian.db');
  database = openDatabase(databasePath);
  return database;
}

afterEach(() => {
  if (database?.open) database.close();
  database = undefined;
  if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  temporaryDirectory = undefined;
  databasePath = undefined;
  vi.restoreAllMocks();
});

describe('AutoMod detectors and validation', () => {
  it('filters configured link domains, prohibited words, capitalization, and mentions', () => {
    expect(detectFilteredLink('Visit https://evil.example/path', ['good.example'], [])).toBe(true);
    expect(detectFilteredLink('Visit https://sub.good.example/path', ['good.example'], [])).toBe(false);
    expect(detectFilteredLink('https://sub.evil.example', [], ['evil.example'])).toBe(true);
    expect(detectFilteredLink('not a link', [], ['evil.example'])).toBe(false);

    expect(containsProhibitedWord('That is a BLOCKED phrase.', ['blocked phrase'])).toBe(true);
    expect(containsProhibitedWord('The word is inside caterpillar.', ['cat'])).toBe(false);
    expect(exceedsCapsThreshold('THIS MESSAGE IS EXTREMELY LOUD', 0.8, 12)).toBe(true);
    expect(exceedsCapsThreshold('This message is calm and lowercase', 0.8, 12)).toBe(false);
    expect(exceedsMentionThreshold(5, 5)).toBe(true);
    expect(exceedsMentionThreshold(4, 5)).toBe(false);
    expect(countMessageMentions('<@12345678901234567> <@12345678901234567> <@&22345678901234567> @everyone')).toBe(4);

    const settings = {
      ...getAutoModSettings(openTestDatabase(), 'detector-guild'),
      linksEnabled: true,
      allowedDomains: ['good.example']
    };
    expect(detectContentRule('https://evil.example', 0, settings)).toBe('links');
  });

  it('uses bounded spam windows and avoids duplicate action claims', () => {
    const tracker = new SpamTracker();
    expect(tracker.record('guild', 'user', 0, 3, 1)).toBe(false);
    expect(tracker.record('guild', 'user', 500, 3, 1)).toBe(false);
    expect(tracker.record('guild', 'user', 900, 3, 1)).toBe(true);
    expect(tracker.record('guild', 'user', 1501, 3, 1)).toBe(false);

    const guard = new AutoModActionGuard();
    expect(guard.claim('guild', 'user', 'message-1', 1000)).toBe(true);
    guard.release('guild', 'message-1');
    expect(guard.claim('guild', 'user', 'message-2', 1001)).toBe(false);
    expect(guard.claim('guild', 'other-user', 'message-3', 1001)).toBe(true);
  });

  it('validates domain and prohibited-word lists', () => {
    expect(parseDomainList('Example.com, sub.example.org')).toEqual(['example.com', 'sub.example.org']);
    expect(parseDomainList('none')).toEqual([]);
    expect(() => parseDomainList('https://example.com/path')).toThrow(/plain domain names/);
    expect(parseProhibitedWords('Bad word, Another')).toEqual(['bad word', 'another']);
    expect(parseProhibitedWords('none')).toEqual([]);
    expect(() => parseProhibitedWords('one,two,three')).not.toThrow();
  });
});

describe('AutoMod persistence and exemptions', () => {
  it('persists settings and role/channel exemptions across database reopen', () => {
    const firstDatabase = openTestDatabase();
    const settings = getAutoModSettings(firstDatabase, 'persist-guild');
    updateAutoModSettings(firstDatabase, {
      ...settings,
      enabled: true,
      wordsEnabled: true,
      prohibitedWords: ['test phrase'],
      punishment: 'timeout',
      timeoutSeconds: 120
    });
    expect(setAutoModExemption(firstDatabase, {
      guildId: 'persist-guild',
      entityType: 'role',
      entityId: 'trusted-role',
      moderatorUserId: 'admin',
      operation: 'add'
    })).toBe(true);
    expect(setAutoModExemption(firstDatabase, {
      guildId: 'persist-guild',
      entityType: 'channel',
      entityId: 'quiet-channel',
      moderatorUserId: 'admin',
      operation: 'add'
    })).toBe(true);
    expect(listAutoModExemptions(firstDatabase, 'persist-guild')).toHaveLength(2);
    firstDatabase.close();

    database = openDatabase(databasePath!);
    const persisted = getAutoModSettings(database, 'persist-guild');
    expect(persisted).toMatchObject({
      enabled: true,
      wordsEnabled: true,
      prohibitedWords: ['test phrase'],
      punishment: 'timeout',
      timeoutSeconds: 120
    });
    expect(listAutoModExemptions(database, 'persist-guild')).toHaveLength(2);
    expect(messageIsExempt('quiet-channel', [], listAutoModExemptions(database, 'persist-guild'))).toBe(true);
    expect(messageIsExempt('other-channel', ['trusted-role'], listAutoModExemptions(database, 'persist-guild'))).toBe(true);
    expect(setAutoModExemption(database, {
      guildId: 'persist-guild',
      entityType: 'role',
      entityId: 'trusted-role',
      moderatorUserId: 'admin',
      operation: 'remove'
    })).toBe(true);
    expect(listAutoModExemptions(database, 'persist-guild')).toHaveLength(1);
  });
});

function makeMessage(options: {
  id: string;
  content: string;
  userId?: string;
  channelId?: string;
  roleIds?: string[];
  moderatable?: boolean;
}): Message {
  const member = {
    moderatable: options.moderatable ?? true,
    roles: { cache: { map: (callback: (role: { id: string }) => string) => (options.roleIds ?? []).map(id => callback({ id })) } },
    timeout: vi.fn().mockResolvedValue(undefined)
  };
  const guild = {
    id: 'action-guild',
    channels: { fetch: vi.fn().mockResolvedValue(null) }
  };
  const message = {
    id: options.id,
    content: options.content,
    guild,
    guildId: guild.id,
    channelId: options.channelId ?? 'action-channel',
    author: {
      id: options.userId ?? 'action-user',
      bot: false,
      send: vi.fn().mockResolvedValue(undefined)
    },
    webhookId: null,
    member,
    mentions: { users: { size: 0 }, roles: { size: 0 }, everyone: false },
    client: { user: { id: 'spartian-bot' } },
    delete: vi.fn().mockResolvedValue(undefined)
  };
  return message as unknown as Message;
}

describe('AutoMod actions', () => {
  it('applies configured warn, delete, and timeout punishments and persists their cases', async () => {
    const db = openTestDatabase();
    const baseSettings = getAutoModSettings(db, 'action-guild');
    updateAutoModSettings(db, {
      ...baseSettings,
      enabled: true,
      wordsEnabled: true,
      prohibitedWords: ['blocked'],
      punishment: 'warn'
    });
    const warning = makeMessage({ id: 'warning-message', content: 'blocked phrase' });
    await handleAutoModMessage(warning, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      spamTracker: new SpamTracker(),
      now: () => 10_000
    });
    expect(warning.author.send).toHaveBeenCalledOnce();
    expect(listWarnings(db, 'action-guild', 'action-user')).toHaveLength(1);

    updateAutoModSettings(db, { ...getAutoModSettings(db, 'action-guild'), punishment: 'delete' });
    const deletion = makeMessage({ id: 'delete-message', content: 'blocked phrase', userId: 'delete-user' });
    await handleAutoModMessage(deletion, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      spamTracker: new SpamTracker(),
      now: () => 20_000
    });
    expect(deletion.delete).toHaveBeenCalledOnce();

    updateAutoModSettings(db, { ...getAutoModSettings(db, 'action-guild'), punishment: 'timeout' });
    const timeout = makeMessage({ id: 'timeout-message', content: 'blocked phrase', userId: 'timeout-user' });
    await handleAutoModMessage(timeout, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      spamTracker: new SpamTracker(),
      now: () => 30_000
    });
    expect(timeout.member?.timeout).toHaveBeenCalledWith(300_000, 'SPARTIAN AutoMod: words rule');

    const rows = db.prepare(`
      SELECT rule, punishment, COUNT(*) AS count
      FROM automod_action_logs
      WHERE guild_id = 'action-guild'
      GROUP BY rule, punishment
    `).all();
    expect(rows).toEqual(expect.arrayContaining([
      { rule: 'words', punishment: 'warn', count: 1 },
      { rule: 'words', punishment: 'delete', count: 1 },
      { rule: 'words', punishment: 'timeout', count: 1 }
    ]));
    expect(rows).toHaveLength(3);

    db.close();
    database = openDatabase(databasePath!);
    expect(database.prepare('SELECT COUNT(*) AS count FROM automod_action_logs WHERE guild_id = ?')
      .get('action-guild')).toEqual({ count: 3 });
    expect(listWarnings(database, 'action-guild', 'action-user')).toHaveLength(1);
  });

  it('does not duplicate actions, skips exempt members, and safely ignores deleted messages', async () => {
    const db = openTestDatabase();
    const baseSettings = getAutoModSettings(db, 'action-guild');
    updateAutoModSettings(db, {
      ...baseSettings,
      enabled: true,
      wordsEnabled: true,
      prohibitedWords: ['blocked'],
      punishment: 'delete'
    });
    setAutoModExemption(db, {
      guildId: 'action-guild',
      entityType: 'role',
      entityId: 'trusted',
      moderatorUserId: 'admin',
      operation: 'add'
    });

    const exempt = makeMessage({ id: 'exempt-message', content: 'blocked', roleIds: ['trusted'] });
    await handleAutoModMessage(exempt, { database: db });
    expect(exempt.delete).not.toHaveBeenCalled();

    const guarded = new AutoModActionGuard();
    const repeated = makeMessage({ id: 'repeat-message', content: 'blocked', userId: 'repeat-user' });
    const dependencies = { database: db, actionGuard: guarded, now: () => 40_000 };
    await handleAutoModMessage(repeated, dependencies);
    await handleAutoModMessage(repeated, dependencies);
    expect(repeated.delete).toHaveBeenCalledOnce();
    await handleAutoModMessage(repeated, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      now: () => 60_000
    });
    expect(repeated.delete).toHaveBeenCalledOnce();

    const alreadyDeleted = makeMessage({ id: 'gone-message', content: 'blocked', userId: 'gone-user' });
    const discordError = Object.assign(Object.create(DiscordAPIError.prototype), { code: 10008 });
    alreadyDeleted.delete = vi.fn().mockRejectedValue(discordError);
    await expect(handleAutoModMessage(alreadyDeleted, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      now: () => 50_000
    })).resolves.toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS count FROM automod_action_logs WHERE message_id = ?')
      .get('gone-message')).toEqual({ count: 0 });

    const nonModeratable = makeMessage({
      id: 'unmanageable-timeout',
      content: 'blocked',
      userId: 'protected-user',
      moderatable: false
    });
    updateAutoModSettings(db, { ...getAutoModSettings(db, 'action-guild'), punishment: 'timeout' });
    await handleAutoModMessage(nonModeratable, {
      database: db,
      actionGuard: new AutoModActionGuard(),
      now: () => 60_000
    });
    expect(nonModeratable.member?.timeout).not.toHaveBeenCalled();
  });

  it('requires Manage Server to change AutoMod settings', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      inGuild: () => true,
      guild: { id: 'guild' },
      memberPermissions: { has: () => false },
      reply,
      options: { getSubcommand: () => 'status' }
    };
    await automodCommand.execute(interaction as unknown as ChatInputCommandInteraction);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: 'You need Manage Server permission to configure AutoMod.',
      ephemeral: true
    }));
  });
});
