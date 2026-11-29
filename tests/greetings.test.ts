import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelType,
  PermissionFlagsBits,
  PermissionsBitField,
  type Guild
} from 'discord.js';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getGreetingSettings,
  openDatabase,
  updateGreetingSettings
} from '../src/database/index.js';
import {
  createGreetingPayload,
  deliverGreeting,
  renderGreetingTemplate
} from '../src/greetings/handler.js';

let database: Database.Database | undefined;
let temporaryDirectory: string | undefined;

function openTestDatabase(): Database.Database {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-greetings-'));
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

describe('welcome and goodbye settings', () => {
  it('stores settings per guild and preserves them after reopening SQLite', () => {
    const firstDatabase = openTestDatabase();
    expect(firstDatabase.pragma('user_version', { simple: true })).toBe(9);
    updateGreetingSettings(firstDatabase, 'guild-one', 'welcome', {
      enabled: true,
      channelId: 'welcome-channel',
      messageTemplate: 'Hello {username} in {server} ({memberCount})',
      embedEnabled: true,
      imageUrl: 'https://cdn.example/welcome.png'
    });
    expect(getGreetingSettings(firstDatabase, 'guild-two', 'welcome')).toMatchObject({
      enabled: false,
      channelId: null,
      messageTemplate: null
    });
    firstDatabase.close();

    database = openDatabase(join(temporaryDirectory!, 'spartian.db'));
    expect(getGreetingSettings(database, 'guild-one', 'welcome')).toMatchObject({
      enabled: true,
      channelId: 'welcome-channel',
      messageTemplate: 'Hello {username} in {server} ({memberCount})',
      embedEnabled: true,
      imageUrl: 'https://cdn.example/welcome.png'
    });
    updateGreetingSettings(database, 'guild-one', 'goodbye', {
      enabled: true,
      channelId: 'goodbye-channel'
    });
    expect(getGreetingSettings(database, 'guild-one', 'welcome').channelId).toBe('welcome-channel');
    expect(getGreetingSettings(database, 'guild-one', 'goodbye').channelId).toBe('goodbye-channel');
  });

  it('renders the welcome user mention and restricts ping parsing to that user', () => {
    const rendered = renderGreetingTemplate(
      'Hi {userMention}, welcome to {server}; member {memberCount}. {unknown}',
      { username: '@everyone', server: 'Example', memberCount: 42, userId: '123456789012345678' }
    );
    expect(rendered).toBe('Hi <@123456789012345678>, welcome to Example; member 42. {unknown}');

    const plainPayload = createGreetingPayload('welcome', {
      guildId: 'guild',
      enabled: true,
      channelId: 'channel',
      messageTemplate: null,
      embedEnabled: false,
      imageUrl: null
    }, { username: 'Alex', server: 'Example', memberCount: 4, userId: '123456789012345678' });
    expect(plainPayload).toEqual({
      content: '<@123456789012345678> welcome to Sparta! 🛡️\n\nWe\'re glad to have you here. Have fun!',
      allowedMentions: { parse: [], users: ['123456789012345678'] }
    });

    const embedPayload = createGreetingPayload('goodbye', {
      guildId: 'guild',
      enabled: true,
      channelId: 'channel',
      messageTemplate: 'Bye {username}',
      embedEnabled: true,
      imageUrl: 'https://cdn.example/goodbye.png'
    }, { username: 'Alex', server: 'Example', memberCount: 3 });
    expect(embedPayload.embeds?.[0]?.toJSON()).toMatchObject({
      title: 'Goodbye from Example',
      description: 'Bye Alex',
      image: { url: 'https://cdn.example/goodbye.png' }
    });
    expect(embedPayload.allowedMentions).toEqual({ parse: [] });

    const welcomeEmbedPayload = createGreetingPayload('welcome', {
      guildId: 'guild',
      enabled: true,
      channelId: 'channel',
      messageTemplate: null,
      embedEnabled: true,
      imageUrl: 'https://cdn.example/welcome.png'
    }, { username: 'Alex', server: 'Example', memberCount: 4, userId: '123456789012345678' });
    expect(welcomeEmbedPayload).toMatchObject({
      content: '<@123456789012345678>',
      allowedMentions: { parse: [], users: ['123456789012345678'] }
    });
    expect(welcomeEmbedPayload.embeds?.[0]?.toJSON()).toMatchObject({
      title: 'Welcome to Sparta',
      description: '<@123456789012345678> welcome to Sparta! 🛡️\n\nWe\'re glad to have you here. Have fun!',
      color: 0x57f287,
      image: { url: 'https://cdn.example/welcome.png' }
    });
  });

  it('sends an enabled greeting only to its configured text channel', async () => {
    const channel = {
      id: 'welcome-channel',
      type: ChannelType.GuildText,
      permissionsFor: () => new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks
      ]),
      send: vi.fn().mockResolvedValue(undefined)
    };
    const guild = {
      id: 'guild',
      name: 'Example',
      memberCount: 9,
      members: { me: { id: 'spartian' } },
      channels: { fetch: vi.fn().mockResolvedValue(channel) }
    } as unknown as Guild;
    const settings = {
      guildId: 'guild',
      enabled: true,
      channelId: channel.id,
      messageTemplate: 'Welcome {username}',
      embedEnabled: false,
      imageUrl: null
    };

    await expect(deliverGreeting(guild, 'welcome', settings, {
      username: 'Alex',
      server: 'Example',
      memberCount: 9,
      userId: '123456789012345678'
    })).resolves.toBe('sent');
    expect(channel.send).toHaveBeenCalledWith({
      content: 'Welcome Alex',
      allowedMentions: { parse: [], users: ['123456789012345678'] }
    });
  });
});
