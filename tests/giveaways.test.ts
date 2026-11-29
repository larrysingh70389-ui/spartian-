import { afterEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  attachGiveawayMessage,
  closeDatabase,
  createGiveaway,
  enterGiveaway,
  finishGiveaway,
  getGiveaway,
  getGiveawayConfiguration,
  getGiveawayRoundWinners,
  initializeDatabase,
  listPendingGiveawayAnnouncements,
  openDatabase,
  updateGiveawayConfiguration,
  markGiveawayAnnouncement
} from '../src/database/index.js';
import { giveawayCommand } from '../src/commands/giveaway.js';
import {
  clearScheduledGiveawayExpirations,
  createGiveawayEmbed,
  createGiveawayEntryComponents
} from '../src/giveaways/handler.js';
import { ChannelType, type ChatInputCommandInteraction } from 'discord.js';
import { vi } from 'vitest';

describe('persistent giveaways', () => {
  let database: ReturnType<typeof openDatabase> | undefined;
  let databasePath: string | undefined;

  afterEach(() => {
    clearScheduledGiveawayExpirations();
    if (database?.open) closeDatabase(database);
    database = undefined;
    if (databasePath) {
      rmSync(databasePath, { force: true });
      rmSync(`${databasePath}-wal`, { force: true });
      rmSync(`${databasePath}-shm`, { force: true });
    }
    databasePath = undefined;
  });

  function makeStartInteraction(input: {
    prize: string;
    duration: number | null;
    winners: number | null;
  }) {
    const channel = {
      id: 'giveaways',
      type: ChannelType.GuildText,
      permissionsFor: vi.fn(() => ({ has: vi.fn().mockReturnValue(true) })),
      send: vi.fn().mockResolvedValue({ id: 'giveaway-message' })
    };
    const guild = {
      id: 'guild-one',
      channels: { fetch: vi.fn().mockResolvedValue(channel) },
      members: { me: { id: 'bot-user' } }
    };
    const interaction = {
      guild,
      user: { id: 'giveaway-host' },
      client: {},
      memberPermissions: { has: vi.fn().mockReturnValue(true) },
      inGuild: vi.fn().mockReturnValue(true),
      options: {
        getSubcommand: vi.fn().mockReturnValue('start'),
        getString: vi.fn().mockReturnValue(input.prize),
        getInteger: vi.fn((name: string) => name === 'duration_minutes' ? input.duration : input.winners)
      },
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined)
    };
    return { interaction, channel, guild };
  }

  it('creates and posts a giveaway after acknowledging the start interaction', async () => {
    database = initializeDatabase(':memory:');
    updateGiveawayConfiguration(database, 'guild-one', {
      channelId: 'giveaways',
      defaultDurationMinutes: 30,
      defaultWinnerCount: 2
    });
    const { interaction, channel } = makeStartInteraction({
      prize: 'A community prize',
      duration: 60,
      winners: 3
    });
    const startedAt = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(startedAt);

    await giveawayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    expect(channel.send).toHaveBeenCalledOnce();
    expect(interaction.editReply).toHaveBeenCalledWith(
      'Giveaway **#1** is live in <#giveaways> for 60 minutes with 3 winners.'
    );
    expect(getGiveaway(database, 1)).toMatchObject({
      guild_id: 'guild-one',
      channel_id: 'giveaways',
      prize: 'A community prize',
      winner_count: 3,
      ends_at_ms: startedAt + 60 * 60_000,
      message_id: 'giveaway-message',
      status: 'active',
      created_by: 'giveaway-host'
    });
  });

  it.each([
    { prize: '   ', duration: 30, winners: 1, response: 'Enter a prize between 1 and 256 characters.' },
    { prize: 'p'.repeat(257), duration: 30, winners: 1, response: 'Enter a prize between 1 and 256 characters.' },
    { prize: 'Prize', duration: 0, winners: 1, response: 'Giveaway duration must be between 1 and 10,080 minutes.' },
    { prize: 'Prize', duration: 10081, winners: 1, response: 'Giveaway duration must be between 1 and 10,080 minutes.' },
    { prize: 'Prize', duration: 30, winners: 0, response: 'Winner count must be between 1 and 20.' },
    { prize: 'Prize', duration: 30, winners: 21, response: 'Winner count must be between 1 and 20.' }
  ])('rejects invalid start values without creating a giveaway', async input => {
    database = initializeDatabase(':memory:');
    updateGiveawayConfiguration(database, 'guild-one', { channelId: 'giveaways' });
    const { interaction, channel, guild } = makeStartInteraction(input);

    await giveawayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(interaction.deferReply).toHaveBeenCalledOnce();
    expect(interaction.editReply).toHaveBeenCalledWith(input.response);
    expect(guild.channels.fetch).not.toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
    expect(database.prepare('SELECT COUNT(*) AS count FROM giveaways').get()).toEqual({ count: 0 });
  });

  it('reports the missing configured announcement channel without creating a giveaway', async () => {
    database = initializeDatabase(':memory:');
    const { interaction, channel } = makeStartInteraction({
      prize: 'A community prize',
      duration: null,
      winners: null
    });

    await giveawayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(interaction.editReply).toHaveBeenCalledWith(
      'Configure a giveaway channel first with /giveaway config.'
    );
    expect(channel.send).not.toHaveBeenCalled();
    expect(database.prepare('SELECT COUNT(*) AS count FROM giveaways').get()).toEqual({ count: 0 });
  });

  function makeGiveaway(endsAtMs = Date.now() + 60_000, winnerCount = 1): number {
    const giveawayId = createGiveaway(database!, {
      guildId: 'guild-one',
      channelId: 'giveaways',
      prize: 'A community prize',
      winnerCount,
      endsAtMs,
      createdBy: 'host'
    });
    expect(attachGiveawayMessage(database!, giveawayId, `message-${giveawayId}`)).toBe(true);
    return giveawayId;
  }

  it('migrates to version 9 and persists per-guild defaults and giveaway posts', () => {
    databasePath = resolve(process.cwd(), 'data', `giveaway-test-${process.pid}-${Date.now()}.db`);
    database = openDatabase(databasePath);
    expect(database.pragma('user_version', { simple: true })).toBe(9);
    expect(getGiveawayConfiguration(database, 'guild-one')).toEqual({
      guildId: 'guild-one',
      channelId: null,
      defaultDurationMinutes: 1440,
      defaultWinnerCount: 1
    });
    updateGiveawayConfiguration(database, 'guild-one', {
      channelId: 'giveaways',
      defaultDurationMinutes: 90,
      defaultWinnerCount: 3
    });
    const giveawayId = makeGiveaway();
    expect(getGiveawayConfiguration(database, 'guild-one')).toMatchObject({
      channelId: 'giveaways',
      defaultDurationMinutes: 90,
      defaultWinnerCount: 3
    });
    expect(getGiveaway(database, giveawayId)).toMatchObject({
      guild_id: 'guild-one',
      channel_id: 'giveaways',
      message_id: `message-${giveawayId}`,
      status: 'active'
    });
    expect(getGiveaway(database, giveawayId + 100)).toBeUndefined();
    database.close();
    database = openDatabase(databasePath);
    expect(getGiveawayConfiguration(database, 'guild-one')).toMatchObject({
      channelId: 'giveaways',
      defaultDurationMinutes: 90,
      defaultWinnerCount: 3
    });
    expect(getGiveaway(database, giveawayId)).toMatchObject({
      message_id: `message-${giveawayId}`,
      prize: 'A community prize',
      status: 'active'
    });
  });

  it('enforces one entry per user and safely ignores duplicate interaction IDs', () => {
    database = openDatabase(':memory:');
    const giveawayId = makeGiveaway();
    const entry = {
      giveawayId,
      guildId: 'guild-one',
      channelId: 'giveaways',
      messageId: `message-${giveawayId}`
    };
    expect(enterGiveaway(database, { ...entry, userId: 'member-one', interactionId: 'interaction-one' }))
      .toBe('entered');
    expect(enterGiveaway(database, { ...entry, userId: 'member-one', interactionId: 'interaction-two' }))
      .toBe('already_entered');
    expect(enterGiveaway(database, { ...entry, userId: 'member-two', interactionId: 'interaction-one' }))
      .toBe('already_entered');
    expect(database.prepare('SELECT COUNT(*) AS count FROM giveaway_entries WHERE giveaway_id = ?')
      .get(giveawayId)).toEqual({ count: 1 });
    expect(enterGiveaway(database, {
      ...entry,
      channelId: 'other-channel',
      userId: 'member-three',
      interactionId: 'interaction-three'
    })).toBe('missing');
  });

  it('records winner rounds and avoids prior winners when another entrant is available', () => {
    database = openDatabase(':memory:');
    const giveawayId = makeGiveaway(Date.now() + 60_000, 1);
    const entryBase = {
      giveawayId,
      guildId: 'guild-one',
      channelId: 'giveaways',
      messageId: `message-${giveawayId}`
    };
    for (const [userId, interactionId] of [
      ['member-a', 'interaction-a'],
      ['member-b', 'interaction-b'],
      ['member-c', 'interaction-c']
    ]) {
      expect(enterGiveaway(database, { ...entryBase, userId, interactionId })).toBe('entered');
    }

    const first = finishGiveaway(database, giveawayId, 'manual', Date.now(), () => 0);
    expect(first.status).toBe('ended');
    expect(first.winners).toHaveLength(1);
    const reroll = finishGiveaway(database, giveawayId, 'reroll', Date.now(), () => 0);
    expect(reroll.status).toBe('rerolled');
    expect(reroll.winners).toHaveLength(1);
    expect(reroll.winners).not.toEqual(first.winners);
    expect(getGiveawayRoundWinners(database, giveawayId)).toHaveLength(2);
    expect(getGiveaway(database, giveawayId)?.status).toBe('ended');
  });

  it('serializes expiry and manual-end races and queues each announcement once', () => {
    database = openDatabase(':memory:');
    const dueAt = Date.now() - 1_000;
    const giveawayId = makeGiveaway(dueAt);
    const entry = enterGiveaway(database, {
      giveawayId,
      guildId: 'guild-one',
      channelId: 'giveaways',
      messageId: `message-${giveawayId}`,
      userId: 'member-one',
      interactionId: 'interaction-one'
    });
    expect(entry).toBe('expired');
    expect(finishGiveaway(database, giveawayId, 'expiry', dueAt - 1).status).toBe('not_due');
    expect(finishGiveaway(database, giveawayId, 'expiry', dueAt).status).toBe('ended');
    expect(finishGiveaway(database, giveawayId, 'manual', dueAt).status).toBe('not_active');
    const pending = listPendingGiveawayAnnouncements(database);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      giveaway: { id: giveawayId, status: 'ended' },
      winners: []
    });
    expect(markGiveawayAnnouncement(database, pending[0]!.round.id, 'announcement-one')).toBe(true);
    expect(markGiveawayAnnouncement(database, pending[0]!.round.id, 'announcement-two')).toBe(false);
    expect(listPendingGiveawayAnnouncements(database)).toHaveLength(0);
  });

  it('renders persistent entry controls and exposes the five management subcommands', () => {
    database = openDatabase(':memory:');
    const giveawayId = makeGiveaway();
    expect(createGiveawayEntryComponents(giveawayId)[0]?.toJSON().components[0]?.custom_id)
      .toBe(`spartian:giveaway:enter:${giveawayId}`);
    expect(JSON.stringify(createGiveawayEmbed(getGiveaway(database, giveawayId)!))).toContain('A community prize');
    expect(giveawayCommand.data.toJSON().options?.map(option => option.name))
      .toEqual(['start', 'end', 'reroll', 'list', 'config']);
  });
});
