import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelType,
  PermissionFlagsBits,
  PermissionsBitField,
  type Guild,
  type Message
} from 'discord.js';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getLoggingConfiguration,
  loggingCategoryNames,
  openDatabase,
  setLoggingCategory,
  updateLoggingSettings
} from '../src/database/index.js';
import {
  logMessageEdit,
  publishServerLog,
  ServerLogDeduper
} from '../src/logging/handler.js';

let database: Database.Database | undefined;
let temporaryDirectory: string | undefined;

function openTestDatabase(): Database.Database {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-logging-'));
  database = openDatabase(join(temporaryDirectory, 'spartian.db'));
  return database;
}

afterEach(() => {
  if (database?.open) database.close();
  database = undefined;
  if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  temporaryDirectory = undefined;
  vi.restoreAllMocks();
});

describe('server logging configuration', () => {
  it('persists channel, enable state, and independent event categories per guild', () => {
    const firstDatabase = openTestDatabase();
    expect(firstDatabase.pragma('user_version', { simple: true })).toBe(9);
    expect(loggingCategoryNames).toHaveLength(11);
    updateLoggingSettings(firstDatabase, 'logging-guild-one', {
      enabled: true,
      channelId: 'log-channel'
    });
    setLoggingCategory(firstDatabase, 'logging-guild-one', 'message_edits', false);
    firstDatabase.close();

    database = openDatabase(join(temporaryDirectory!, 'spartian.db'));
    expect(getLoggingConfiguration(database, 'logging-guild-one')).toMatchObject({
      enabled: true,
      channelId: 'log-channel',
      categories: {
        message_edits: false,
        message_deletions: true,
        voice: true
      }
    });
    expect(getLoggingConfiguration(database, 'logging-guild-two')).toMatchObject({
      enabled: false,
      channelId: null,
      categories: { message_edits: true }
    });
  });
});

describe('server logging delivery and privacy', () => {
  it('deduplicates repeated events and never includes message content', async () => {
    const db = openTestDatabase();
    updateLoggingSettings(db, 'logging-guild', {
      enabled: true,
      channelId: 'log-channel'
    });
    const channel = {
      id: 'log-channel',
      type: ChannelType.GuildText,
      permissionsFor: () => new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks
      ]),
      send: vi.fn().mockResolvedValue(undefined)
    };
    const guild = {
      id: 'logging-guild',
      name: 'Example server',
      members: { me: { id: 'spartian' } },
      channels: { fetch: vi.fn().mockResolvedValue(channel) }
    } as unknown as Guild;
    const deduper = new ServerLogDeduper();
    const message = {
      id: 'edited-message',
      guild,
      channelId: 'conversation-channel',
      author: { id: 'member-id' },
      editedTimestamp: new Date('2025-01-01T00:00:00.000Z'),
      content: 'sensitive message content that must not be logged'
    } as unknown as Message;

    await expect(logMessageEdit(message, message, {
      database: db,
      deduper,
      now: () => 1_000
    })).resolves.toBe('sent');
    await expect(logMessageEdit(message, message, {
      database: db,
      deduper,
      now: () => 1_001
    })).resolves.toBe('duplicate');
    expect(channel.send).toHaveBeenCalledOnce();
    const sentPayload = channel.send.mock.calls[0]?.[0] as {
      embeds: Array<{ toJSON(): Record<string, unknown> }>;
      allowedMentions: { parse: string[] };
    };
    expect(JSON.stringify(sentPayload.embeds[0]?.toJSON())).not.toContain('sensitive message content');
    expect(sentPayload.allowedMentions).toEqual({ parse: [] });
  });

  it('respects disabled logging categories and expires deduplication claims', async () => {
    const db = openTestDatabase();
    updateLoggingSettings(db, 'category-guild', {
      enabled: true,
      channelId: 'log-channel'
    });
    setLoggingCategory(db, 'category-guild', 'voice', false);
    const channel = {
      id: 'log-channel',
      type: ChannelType.GuildText,
      permissionsFor: () => new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks
      ]),
      send: vi.fn().mockResolvedValue(undefined)
    };
    const guild = {
      id: 'category-guild',
      members: { me: { id: 'spartian' } },
      channels: { fetch: vi.fn().mockResolvedValue(channel) }
    } as unknown as Guild;
    await expect(publishServerLog(guild, 'voice', 'voice-event', 'Voice change', [], {
      database: db
    })).resolves.toBe('category-disabled');
    expect(channel.send).not.toHaveBeenCalled();

    const deduper = new ServerLogDeduper();
    expect(deduper.claim('guild', 'event', 100)).toBe(true);
    expect(deduper.claim('guild', 'event', 101)).toBe(false);
    expect(deduper.claim('guild', 'event', 60_101)).toBe(true);
  });
});
