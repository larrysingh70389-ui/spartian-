import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PermissionFlagsBits,
  type ChatInputCommandInteraction
} from 'discord.js';
import Database from 'better-sqlite3';
import { loadCommands } from '../src/commands/index.js';
import { commandsNeedUpdate } from '../src/commands/registration.js';
import {
  closeDatabase,
  getModerationCase,
  initializeDatabase,
  listModerationCases,
  listWarnings,
  openDatabase,
  recordModerationCase,
  revokeWarning
} from '../src/database/index.js';
import type { SpartianCommand } from '../src/commands/types.js';
import { moderatorCanTarget, requireModerationPermission } from '../src/commands/moderation-utils.js';

let commands: SpartianCommand[];
let commandDatabase: Database.Database | undefined;
let commandDatabaseDirectory: string | undefined;
let configSchema: typeof import('../src/config.js').configSchema;
let sayAllowedMentions: typeof import('../src/commands/say.js').sayAllowedMentions;
let sayCommand: typeof import('../src/commands/say.js').sayCommand;
let banCommand: typeof import('../src/commands/moderation.js').banCommand;
let kickCommand: typeof import('../src/commands/moderation.js').kickCommand;
let logger: typeof import('../src/logger.js').logger;

beforeAll(async () => {
  process.env.DISCORD_TOKEN = 'test-token';
  process.env.CLIENT_ID = '12345678901234567';
  process.env.OWNER_IDS = '12345678901234567,22345678901234567';
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'info';
  commands = await loadCommands();
  commandDatabaseDirectory = mkdtempSync(join(tmpdir(), 'spartian-command-db-'));
  commandDatabase = initializeDatabase(join(commandDatabaseDirectory, 'spartian.db'));
  ({ configSchema } = await import('../src/config.js'));
  ({ sayAllowedMentions, sayCommand } = await import('../src/commands/say.js'));
  ({ banCommand, kickCommand } = await import('../src/commands/moderation.js'));
  ({ logger } = await import('../src/logger.js'));
});

afterAll(() => {
  if (commandDatabase?.open) closeDatabase(commandDatabase);
  if (commandDatabaseDirectory) rmSync(commandDatabaseDirectory, { recursive: true, force: true });
});

afterEach(() => vi.restoreAllMocks());

describe('SPARTIAN command registry', () => {
  it('validates required environment values and owner ID lists', () => {
    const validConfiguration = {
      DISCORD_TOKEN: 'test-token',
      CLIENT_ID: '12345678901234567',
      OWNER_IDS: '12345678901234567,22345678901234567'
    };
    const parsed = configSchema.safeParse(validConfiguration);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.OWNER_IDS).toEqual(['12345678901234567', '22345678901234567']);
    }
    expect(configSchema.safeParse({ ...validConfiguration, CLIENT_ID: 'invalid' }).success).toBe(false);
    expect(configSchema.safeParse({ ...validConfiguration, OWNER_IDS: 'not-a-discord-id' }).success).toBe(false);
    expect(configSchema.safeParse({ ...validConfiguration, OWNER_IDS: undefined }).success).toBe(false);
  });

  it('loads unique, valid slash-command definitions', () => {
    const definitions = commands.map(command => command.data.toJSON());
    const names = definitions.map(command => command.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining([
      'help', 'ping', 'say', 'ban', 'kick', 'timeout', 'unban', 'untimeout',
      'warn', 'warnings', 'unwarn', 'clear', 'purge', 'softban', 'nickname',
      'lock', 'unlock', 'slowmode', 'modlogs', 'modstats', 'case', 'automod',
      'welcome', 'goodbye', 'autorole', 'reactionrole', 'logging',
      'ticket', 'suggest', 'suggestion', 'giveaway'
    ]));
    for (const definition of definitions) {
      expect(definition.name).toMatch(/^[\w-]{1,32}$/);
      expect(definition.description.length).toBeGreaterThan(0);
    }
  });

  it('includes required message length constraints for /say', () => {
    const sayDefinition = sayCommand.data.toJSON();
    const messageOption = sayDefinition.options?.find(option => option.name === 'message');
    expect(messageOption).toMatchObject({
      required: true,
      min_length: 1,
      max_length: 2000
    });
  });

  it('registers the complete AutoMod subcommand set with Manage Server visibility', () => {
    const definition = commands.find(command => command.data.name === 'automod')?.data.toJSON();
    expect(definition?.default_member_permissions).toBe(String(PermissionFlagsBits.ManageGuild));
    const subcommands = (definition?.options ?? []).map(option => option.name);
    expect(subcommands).toEqual(expect.arrayContaining([
      'enable', 'disable', 'status', 'config', 'spam', 'links', 'words',
      'caps', 'mentions', 'exemptions', 'punishment'
    ]));
  });

  it('registers all Milestone 3 command groups and subcommands', () => {
    const expected: Record<string, string[]> = {
      welcome: ['enable', 'disable', 'config', 'test'],
      goodbye: ['enable', 'disable', 'config', 'test'],
      autorole: ['enable', 'disable', 'set', 'remove', 'status'],
      reactionrole: ['create', 'remove', 'list'],
      logging: ['enable', 'disable', 'config', 'test']
    };
    for (const [name, required] of Object.entries(expected)) {
      const definition = commands.find(command => command.data.name === name)?.data.toJSON();
      const subcommands = (definition?.options ?? []).map(option => option.name);
      expect(subcommands).toEqual(expect.arrayContaining(required));
      expect(definition?.default_member_permissions).toBe(String(PermissionFlagsBits.ManageGuild));
    }
  });

  it('registers all Milestone 4 command groups and subcommands', () => {
    const expected: Record<string, string[]> = {
      ticket: ['setup', 'panel', 'config', 'close', 'claim', 'reopen', 'add', 'remove', 'transcript'],
      suggestion: ['setup', 'config', 'approve', 'reject', 'status'],
      giveaway: ['start', 'end', 'reroll', 'list', 'config']
    };
    for (const [name, required] of Object.entries(expected)) {
      const definition = commands.find(command => command.data.name === name)?.data.toJSON();
      const subcommands = (definition?.options ?? []).map(option => option.name);
      expect(subcommands).toEqual(expect.arrayContaining(required));
    }
    const suggestDefinition = commands.find(command => command.data.name === 'suggest')?.data.toJSON();
    expect(suggestDefinition?.options?.find(option => option.name === 'message')).toMatchObject({
      required: true,
      min_length: 1,
      max_length: 2000
    });
  });

  it('does not rely on Discord role permissions for owner-only commands', () => {
    for (const command of [banCommand, kickCommand, sayCommand]) {
      expect(command.data.toJSON().default_member_permissions ?? null).toBeNull();
    }
  });

  it('does not re-register unchanged slash commands', () => {
    const desired = commands.map(command => command.data.toJSON() as unknown as Record<string, unknown>);
    const registered = desired.map(command => {
      const options = Array.isArray(command.options) ? command.options : [];
      return {
        ...command,
        id: 'discord-command-id',
        default_member_permissions: command.default_member_permissions ?? null,
        options: options.map(option => {
          const normalized = { ...(option as Record<string, unknown>) };
          if (normalized.required === false) delete normalized.required;
          return normalized;
        })
      };
    });
    expect(commandsNeedUpdate(registered, desired)).toBe(false);
    const changed = desired.map(command => ({ ...command }));
    changed[0] = { ...changed[0], description: 'Changed' };
    expect(commandsNeedUpdate(registered, changed)).toBe(true);
  });

  it('treats Discord-omitted builder defaults as unchanged', () => {
    const desired = [{
      name: 'automod',
      description: 'Configure AutoMod',
      options: [{
        type: 1,
        name: 'status',
        description: 'View settings',
        name_localizations: null,
        description_localizations: null,
        options: []
      }]
    }];
    const discordResponse = [{
      name: 'automod',
      description: 'Configure AutoMod',
      type: 1,
      nsfw: false,
      default_member_permissions: null,
      options: [{
        type: 1,
        name: 'status',
        description: 'View settings'
      }]
    }];
    expect(commandsNeedUpdate(discordResponse, desired)).toBe(false);
  });
});

describe('SQLite database', () => {
  it('creates its directory, uses foreign keys and WAL, and persists transactional writes', () => {
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-sqlite-'));
    const databasePath = join(temporaryDirectory, 'nested', 'spartian.db');
    let database: Database.Database | undefined;

    try {
      database = openDatabase(databasePath);
      expect(existsSync(databasePath)).toBe(true);
      expect(database.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(database.pragma('journal_mode', { simple: true })).toBe('wal');

      const caseId = recordModerationCase(database, {
        guildId: 'test-guild',
        targetUserId: 'target-user',
        moderatorUserId: 'owner-user',
        action: 'ban',
        reason: 'Persistence test'
      });

      closeDatabase(database);

      database = openDatabase(databasePath);
      const persistedCase = database.prepare(`
        SELECT guild_id, target_user_id, moderator_user_id, action, reason
        FROM moderation_cases
        WHERE id = ?
      `).get(caseId);
      expect(persistedCase).toEqual({
        guild_id: 'test-guild',
        target_user_id: 'target-user',
        moderator_user_id: 'owner-user',
        action: 'ban',
        reason: 'Persistence test'
      });
    } finally {
      if (database?.open) closeDatabase(database);
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('migrates moderation history without deleting the original rows', () => {
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-migration-'));
    const databasePath = join(temporaryDirectory, 'legacy.db');
    const legacy = new Database(databasePath);
    legacy.exec(`
      CREATE TABLE guild_settings (
        guild_id TEXT PRIMARY KEY,
        prefix TEXT NOT NULL DEFAULT '!',
        welcome_channel_id TEXT,
        log_channel_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE moderation_cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        target_user_id TEXT NOT NULL,
        moderator_user_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('ban', 'kick', 'timeout', 'warn', 'unban')),
        reason TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO moderation_cases (guild_id, target_user_id, moderator_user_id, action, reason)
      VALUES ('legacy-guild', 'legacy-target', 'legacy-mod', 'warn', 'Keep this warning');
    `);
    legacy.close();

    let database: Database.Database | undefined;
    try {
      database = openDatabase(databasePath);
      expect(database.prepare('SELECT reason FROM moderation_cases WHERE id = 1').get()).toEqual({
        reason: 'Keep this warning'
      });
      expect(getModerationCase(database, 'legacy-guild', 1)).toMatchObject({
        target_id: 'legacy-target',
        action: 'warn',
        reason: 'Keep this warning'
      });
      expect(database.pragma('user_version', { simple: true })).toBe(9);
      expect(database.prepare(`
        SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'logging_settings'
      `).get()).toEqual({ name: 'logging_settings' });
    } finally {
      if (database?.open) closeDatabase(database);
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('creates, retrieves, and revokes warnings transactionally', () => {
    const database = commandDatabase!;
    const warningCaseId = recordModerationCase(database, {
      guildId: 'warning-test-guild',
      targetUserId: 'warning-target',
      moderatorUserId: 'warning-mod',
      action: 'warn',
      reason: 'Test warning'
    });

    expect(listWarnings(database, 'warning-test-guild', 'warning-target')).toHaveLength(1);
    expect(getModerationCase(database, 'warning-test-guild', warningCaseId)?.action).toBe('warn');

    const removalCaseId = revokeWarning(
      database,
      'warning-test-guild',
      warningCaseId,
      'warning-mod',
      'Warning revoked'
    );
    expect(removalCaseId).toBeTypeOf('number');
    expect(listWarnings(database, 'warning-test-guild', 'warning-target')).toEqual([]);
    expect(getModerationCase(database, 'warning-test-guild', removalCaseId!)?.action).toBe('unwarn');
  });
});

describe('moderation authorization helpers', () => {
  it('requires both the moderator and bot permissions', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      inGuild: () => true,
      guild: {},
      memberPermissions: { has: () => false },
      appPermissions: { has: () => true },
      reply
    };
    expect(await requireModerationPermission(
      interaction as unknown as ChatInputCommandInteraction,
      PermissionFlagsBits.BanMembers
    )).toBe(false);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ephemeral: true }));

    interaction.memberPermissions.has = () => true;
    interaction.appPermissions.has = () => false;
    reply.mockClear();
    expect(await requireModerationPermission(
      interaction as unknown as ChatInputCommandInteraction,
      PermissionFlagsBits.BanMembers
    )).toBe(false);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'SPARTIAN is missing the required server permission.' }));
  });

  it('prevents moderation of equal- or higher-ranked members except by the server owner', () => {
    const member = (id: string, position: number) => ({
      id,
      roles: {
        highest: {
          comparePositionTo: (other: { position: number }) => position - other.position,
          position
        }
      }
    });
    const moderator = member('moderator', 5);
    expect(moderatorCanTarget(
      moderator as never,
      member('lower', 2) as never,
      'guild-owner'
    )).toBe(true);
    expect(moderatorCanTarget(
      moderator as never,
      member('equal', 5) as never,
      'guild-owner'
    )).toBe(false);
    expect(moderatorCanTarget(
      moderator as never,
      member('higher', 7) as never,
      'guild-owner'
    )).toBe(false);
    expect(moderatorCanTarget(
      member('guild-owner', 1) as never,
      member('higher', 7) as never,
      'guild-owner'
    )).toBe(true);
  });
});

function makeInteraction(options: {
  message?: string;
  selectedChannel?: ReturnType<typeof makeChannel> | null;
  permissions?: bigint[];
  botPermissions?: bigint[];
  commandName?: string;
  subcommand?: string;
  userId?: string;
  guildOwnerId?: string;
} = {}) {
  const channel = makeChannel('current');
  const selectedChannel = options.selectedChannel ?? null;
  const permissions = new Set(options.permissions ?? []);
  const botPermissions = new Set(options.botPermissions ?? []);
  let deferred = false;
  let replied = false;
  const targetMember = {
    id: '77777777777777777',
    kickable: true,
    bannable: true,
    moderatable: true,
    manageable: true,
    kick: vi.fn().mockResolvedValue(undefined),
    timeout: vi.fn().mockResolvedValue(undefined),
    setNickname: vi.fn().mockResolvedValue(undefined),
    roles: { highest: { comparePositionTo: () => -1 } }
  };
  const moderatorMember = {
    id: options.userId ?? '12345678901234567',
    roles: { highest: { comparePositionTo: () => 1 } }
  };
  const guild = {
    id: 'test-guild',
    ownerId: options.guildOwnerId ?? '99999999999999999',
    roles: { everyone: { id: 'test-guild' } },
    members: {
      ban: vi.fn().mockResolvedValue(undefined),
      unban: vi.fn().mockResolvedValue(undefined),
      cache: new Map([
        [targetMember.id, targetMember],
        [moderatorMember.id, moderatorMember]
      ]),
      fetch: vi.fn().mockImplementation(async (id: string) => id === targetMember.id ? targetMember : moderatorMember)
    }
  };
  const interaction = {
    get deferred() { return deferred; },
    get replied() { return replied; },
    inGuild: () => true,
    commandName: options.commandName,
    guildId: guild.id,
    user: {
      id: options.userId ?? '12345678901234567',
      tag: 'TestUser#0001'
    },
    guild,
    channel,
    channelId: channel.id,
    client: { user: { id: '88888888888888888' } },
    memberPermissions: { has: (permission: bigint) => permissions.has(permission) },
    appPermissions: { has: (permission: bigint) => botPermissions.has(permission) },
    options: {
      getSubcommand: () => options.subcommand ?? '',
      getString: () => options.message ?? 'hi',
      getUser: () => ({ id: '77777777777777777', tag: 'Target#0001' }),
      getInteger: () => 5,
      getChannel: () => selectedChannel,
      getBoolean: () => false
    },
    deferReply: vi.fn().mockImplementation(async () => { deferred = true; }),
    editReply: vi.fn().mockResolvedValue(undefined),
    deleteReply: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockImplementation(async () => { replied = true; })
  };
  return { interaction, channel, guild, member: targetMember };
}

function makeChannel(id: string) {
  return {
    id,
    isTextBased: () => true,
    send: vi.fn().mockResolvedValue(undefined)
  };
}

describe('/say', () => {
  it('sends the exact text with mentions disabled and removes the private acknowledgement', async () => {
    const { interaction, channel } = makeInteraction({ message: 'hi' });
    await sayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(channel.send).toHaveBeenCalledWith({
      content: 'hi',
      allowedMentions: { parse: [], repliedUser: false }
    });

    expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    expect(interaction.deleteReply).toHaveBeenCalledOnce();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('requires Manage Messages to send to another channel', async () => {
    const otherChannel = makeChannel('other');
    const { interaction, channel } = makeInteraction({ selectedChannel: otherChannel });
    await sayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(otherChannel.send).not.toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ ephemeral: true }));
  });

  it('requires explicit authorization before parsing mentions', async () => {
    expect(sayAllowedMentions(false, true)).toEqual({ parse: [], repliedUser: false });
    expect(sayAllowedMentions(true, false)).toEqual({ parse: ['users', 'roles'], repliedUser: false });
    expect(sayAllowedMentions(true, true)).toEqual({
      parse: ['users', 'roles', 'everyone'],
      repliedUser: false
    });
  });

  describe('/giveaway', () => {
    it('defers the read-only list response before editing it', async () => {
      const command = commands.find(candidate => candidate.data.name === 'giveaway');
      expect(command).toBeDefined();
      const { interaction } = makeInteraction({
        commandName: 'giveaway',
        subcommand: 'list',
        permissions: [PermissionFlagsBits.ManageGuild]
      });

      await command!.execute(interaction as unknown as ChatInputCommandInteraction);

      expect(interaction.deferReply).toHaveBeenCalledOnce();
      expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
      expect(interaction.reply).not.toHaveBeenCalled();
      expect(interaction.editReply).toHaveBeenCalledOnce();
      expect(interaction.deferReply.mock.invocationCallOrder[0])
        .toBeLessThan(interaction.editReply.mock.invocationCallOrder[0]!);
    });
  });

  describe('moderation action persistence', () => {
    it('does not record or report a ban when Discord rejects it', async () => {
      const { interaction, guild } = makeInteraction({
        commandName: 'ban',
        userId: '12345678901234567',
        permissions: [PermissionFlagsBits.BanMembers],
        botPermissions: [PermissionFlagsBits.BanMembers]
      });
      guild.members.ban.mockRejectedValue(new Error('Discord rejected the ban'));
      const before = listModerationCases(commandDatabase!, 'test-guild', '77777777777777777').length;
      await banCommand.execute(interaction as unknown as ChatInputCommandInteraction);

      expect(interaction.editReply).toHaveBeenCalledWith('The moderation action could not be completed.');
      expect(listModerationCases(commandDatabase!, 'test-guild', '77777777777777777')).toHaveLength(before);
    });
  });

  describe.each([
    ['/ban', () => banCommand],
    ['/kick', () => kickCommand],
    ['/say', () => sayCommand]
  ])('%s owner authorization', (_name, getCommand) => {
    const scenarios = [
      {
        role: 'listed owner',
        id: '12345678901234567',
        permissions: [PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        botPermissions: [PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        authorized: true
      },
      {
        role: 'second listed owner',
        id: '22345678901234567',
        permissions: [PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        botPermissions: [PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        authorized: true
      },
      { role: 'ordinary member', id: '32345678901234567', authorized: false },
      {
        role: 'server administrator',
        id: '42345678901234567',
        permissions: [PermissionFlagsBits.Administrator, PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        authorized: false
      },
      {
        role: 'server owner',
        id: '52345678901234567',
        guildOwnerId: '52345678901234567',
        permissions: [PermissionFlagsBits.Administrator, PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers],
        authorized: false
      }
    ];

    it.each(scenarios)('$role is $authorized', async scenario => {
      const { interaction, channel, guild, member } = makeInteraction({
        commandName: _name.slice(1),
        userId: scenario.id,
        guildOwnerId: scenario.guildOwnerId,
        permissions: scenario.permissions,
        botPermissions: scenario.botPermissions
      });
      const unauthorizedLog = vi.spyOn(logger, 'warn');
      await getCommand().execute(interaction as unknown as ChatInputCommandInteraction);

      if (!scenario.authorized) {
        expect(interaction.reply).toHaveBeenCalledWith({
          content: 'You are not authorized to use this command.',
          ephemeral: true
        });
        expect(unauthorizedLog).toHaveBeenCalledWith(
          'Unauthorized owner-only command attempt',
          expect.objectContaining({ command: _name.slice(1), userId: scenario.id })
        );
        expect(guild.members.ban).not.toHaveBeenCalled();
        expect(guild.members.fetch).not.toHaveBeenCalled();
        expect(member.kick).not.toHaveBeenCalled();
        expect(channel.send).not.toHaveBeenCalled();
        return;
      }

      expect(interaction.reply).not.toHaveBeenCalledWith(expect.objectContaining({
        content: 'You are not authorized to use this command.'
      }));
      if (_name === '/ban') expect(guild.members.ban).toHaveBeenCalledOnce();
      if (_name === '/kick') expect(member.kick).toHaveBeenCalledOnce();
      if (_name === '/say') expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({ content: 'hi' }));
    });
  });

  it('requires Manage Messages before enabling mention parsing', async () => {
    const interaction = makeInteraction().interaction;
    interaction.options.getBoolean = () => true;
    await sayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(interaction.deferReply).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ ephemeral: true }));
  });

  it('allows another channel and user/role mentions only with authorization', async () => {
    const otherChannel = makeChannel('other');
    const { interaction } = makeInteraction({
      selectedChannel: otherChannel,
      permissions: [PermissionFlagsBits.ManageMessages]
    });
    interaction.options.getBoolean = () => true;
    await sayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(otherChannel.send).toHaveBeenCalledWith({
      content: 'hi',
      allowedMentions: { parse: ['users', 'roles'], repliedUser: false }
    });
  });

  it('only enables @everyone parsing when both caller and bot have permission', async () => {
    const { interaction, channel } = makeInteraction({
      permissions: [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.MentionEveryone]
    });
    interaction.options.getBoolean = () => true;
    await sayCommand.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({
      allowedMentions: { parse: ['users', 'roles'], repliedUser: false }
    }));

    const authorized = makeInteraction({
      permissions: [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.MentionEveryone],
      botPermissions: [PermissionFlagsBits.MentionEveryone]
    });
    authorized.interaction.options.getBoolean = () => true;
    await sayCommand.execute(authorized.interaction as unknown as ChatInputCommandInteraction);
    expect(authorized.channel.send).toHaveBeenCalledWith(expect.objectContaining({
      allowedMentions: { parse: ['users', 'roles', 'everyone'], repliedUser: false }
    }));
  });
});
