import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildMember,
  type MessageReaction,
  type Role,
  type User
} from 'discord.js';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addAutoRole,
  createReactionRole,
  getAutoRoleConfiguration,
  getReactionRole,
  listReactionRoles,
  openDatabase,
  removeAutoRole,
  removeReactionRole,
  setAutoRoleEnabled
} from '../src/database/index.js';
import { handleAutoRoleMember } from '../src/roles/autorole.js';
import { handleReactionRoleAdd, handleReactionRoleRemove } from '../src/roles/reaction-handler.js';
import { requireRoleManagement, roleIsConfigurable } from '../src/commands/server-admin-utils.js';

let database: Database.Database | undefined;
let temporaryDirectory: string | undefined;

function openTestDatabase(): Database.Database {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'spartian-roles-'));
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

describe('role configuration persistence', () => {
  it('stores multiple automatic and reaction roles with server isolation', () => {
    const firstDatabase = openTestDatabase();
    expect(firstDatabase.pragma('user_version', { simple: true })).toBe(9);
    addAutoRole(firstDatabase, 'role-guild-one', 'role-a', 'admin');
    addAutoRole(firstDatabase, 'role-guild-one', 'role-b', 'admin');
    setAutoRoleEnabled(firstDatabase, 'role-guild-one', true);
    createReactionRole(firstDatabase, {
      guild_id: 'role-guild-one',
      channel_id: 'channel-one',
      message_id: 'message-one',
      emoji_key: 'unicode:👍',
      emoji_display: '👍',
      role_id: 'role-a',
      created_by: 'admin'
    });
    createReactionRole(firstDatabase, {
      guild_id: 'role-guild-one',
      channel_id: 'channel-one',
      message_id: 'message-one',
      emoji_key: 'unicode:🎉',
      emoji_display: '🎉',
      role_id: 'role-b',
      created_by: 'admin'
    });
    firstDatabase.close();

    database = openDatabase(join(temporaryDirectory!, 'spartian.db'));
    expect(getAutoRoleConfiguration(database, 'role-guild-one')).toEqual({
      guildId: 'role-guild-one',
      enabled: true,
      roleIds: ['role-a', 'role-b']
    });
    expect(getAutoRoleConfiguration(database, 'role-guild-two')).toMatchObject({
      enabled: false,
      roleIds: []
    });
    expect(listReactionRoles(database, 'role-guild-one')).toHaveLength(2);
    expect(getReactionRole(database, 'role-guild-one', 'message-one', 'unicode:👍')?.role_id).toBe('role-a');
    expect(listReactionRoles(database, 'role-guild-two')).toEqual([]);
    expect(removeAutoRole(database, 'role-guild-one', 'role-a')).toBe(true);
    expect(removeReactionRole(database, 'role-guild-one', 'message-one', 'unicode:👍')).toBe(true);
    expect(listReactionRoles(database, 'role-guild-one')).toHaveLength(1);
  });
});

describe('role permissions and assignment handlers', () => {
  it('requires Manage Server and Manage Roles for role configuration', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      inGuild: () => true,
      guild: {
        members: {
          me: { permissions: { has: () => true } },
          fetchMe: vi.fn()
        }
      },
      memberPermissions: { has: (permission: bigint) => permission === PermissionFlagsBits.ManageGuild },
      reply
    } as unknown as ChatInputCommandInteraction;

    await expect(requireRoleManagement(interaction)).resolves.toBe(false);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: 'You also need Manage Roles permission for this role configuration.',
      ephemeral: true
    }));
  });

  it('enforces bot and administrator role hierarchy, including managed roles', () => {
    const administrator = {
      id: 'moderator',
      roles: { highest: { id: 'admin-role', position: 5 } }
    } as unknown as GuildMember;
    const candidate = (position: number, options: { managed?: boolean; editable?: boolean } = {}) => ({
      id: `role-${position}`,
      managed: options.managed ?? false,
      editable: options.editable ?? true,
      comparePositionTo: (other: { position: number }) => position - other.position
    });
    expect(roleIsConfigurable(candidate(2) as unknown as Role, administrator, 'guild', 'owner')).toBe(true);
    expect(roleIsConfigurable(candidate(5) as unknown as Role, administrator, 'guild', 'owner')).toBe(false);
    expect(roleIsConfigurable(candidate(6) as unknown as Role, administrator, 'guild', 'owner')).toBe(false);
    expect(roleIsConfigurable(candidate(2, { managed: true }) as unknown as Role, administrator, 'guild', 'owner')).toBe(false);
    expect(roleIsConfigurable(candidate(2, { editable: false }) as unknown as Role, administrator, 'guild', 'owner')).toBe(false);
    expect(roleIsConfigurable(candidate(8) as unknown as Role, {
      ...administrator,
      id: 'owner'
    } as GuildMember, 'guild', 'owner')).toBe(true);
  });

  it('assigns configured automatic roles only when enabled and assignable', async () => {
    const db = openTestDatabase();
    addAutoRole(db, 'autorole-guild', 'assignable-role', 'admin');
    addAutoRole(db, 'autorole-guild', 'high-role', 'admin');
    setAutoRoleEnabled(db, 'autorole-guild', true);
    const assigned = new Set<string>();
    const assignable = {
      id: 'assignable-role',
      managed: false,
      editable: true
    };
    const highRole = { id: 'high-role', managed: false, editable: false };
    const member = {
      user: { id: 'new-member', bot: false },
      guild: {
        id: 'autorole-guild',
        roles: {
          fetch: vi.fn().mockImplementation(async (id: string) => id === assignable.id ? assignable : highRole)
        }
      },
      roles: {
        cache: { has: (id: string) => assigned.has(id) },
        add: vi.fn().mockImplementation(async (role: { id: string }) => { assigned.add(role.id); })
      }
    } as unknown as GuildMember;

    await handleAutoRoleMember(member, db);
    expect(member.roles.add).toHaveBeenCalledOnce();
    expect(assigned).toEqual(new Set(['assignable-role']));

    setAutoRoleEnabled(db, 'autorole-guild', false);
    (member.roles.add as ReturnType<typeof vi.fn>).mockClear();
    await handleAutoRoleMember(member, db);
    expect(member.roles.add).not.toHaveBeenCalled();
  });

  it('adds and removes reaction roles for mapped message emoji', async () => {
    const db = openTestDatabase();
    createReactionRole(db, {
      guild_id: 'reaction-guild',
      channel_id: 'reaction-channel',
      message_id: 'reaction-message',
      emoji_key: 'unicode:👍',
      emoji_display: '👍',
      role_id: 'reaction-role',
      created_by: 'admin'
    });
    const assigned = new Set<string>();
    const role = { id: 'reaction-role', managed: false, editable: true };
    const member = {
      roles: {
        cache: { has: (id: string) => assigned.has(id) },
        add: vi.fn().mockImplementation(async (value: { id: string }) => { assigned.add(value.id); }),
        remove: vi.fn().mockImplementation(async (value: { id: string }) => { assigned.delete(value.id); })
      }
    };
    const guild = {
      id: 'reaction-guild',
      members: { fetch: vi.fn().mockResolvedValue(member) },
      roles: { fetch: vi.fn().mockResolvedValue(role) }
    };
    const reaction = {
      emoji: { id: null, name: '👍' },
      partial: false,
      message: { id: 'reaction-message', partial: false, guild }
    } as unknown as MessageReaction;
    const user = { id: 'reacting-member', bot: false } as User;

    await handleReactionRoleAdd(reaction, user, db);
    expect(member.roles.add).toHaveBeenCalledOnce();
    await handleReactionRoleRemove(reaction, user, db);
    expect(member.roles.remove).toHaveBeenCalledOnce();
    expect(assigned.size).toBe(0);
  });
});
