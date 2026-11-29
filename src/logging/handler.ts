import {
  AuditLogEvent,
  ChannelType,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits,
  type Guild,
  type GuildBan,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type PartialGuildMember,
  type PartialMessage,
  type ReadonlyCollection,
  type Role,
  type VoiceState
} from 'discord.js';
import type Database from 'better-sqlite3';
import {
  getDatabase,
  getLoggingConfiguration,
  type LoggingCategory
} from '../database/index.js';
import { logger } from '../logger.js';

export interface ServerLogField {
  name: string;
  value: string;
  inline?: boolean;
}

export type ServerLogResult =
  | 'sent'
  | 'disabled'
  | 'category-disabled'
  | 'unconfigured'
  | 'unavailable'
  | 'duplicate';

export interface ServerLogDependencies {
  database?: Database.Database;
  deduper?: ServerLogDeduper;
  now?: () => number;
}

const dedupeWindowMs = 60_000;
const dedupeCapacity = 5_000;

export class ServerLogDeduper {
  private readonly entries = new Map<string, number>();

  claim(guildId: string, eventKey: string, now: number): boolean {
    for (const [key, expiresAt] of this.entries) {
      if (expiresAt <= now) this.entries.delete(key);
    }

    const key = `${guildId}:${eventKey}`;
    if (this.entries.has(key)) return false;
    this.entries.set(key, now + dedupeWindowMs);
    if (this.entries.size > dedupeCapacity) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest) this.entries.delete(oldest);
    }
    return true;
  }
}

const sharedDeduper = new ServerLogDeduper();

function isUnknownChannel(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === 10003;
}

function limit(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function formatEmbed(title: string, fields: ServerLogField[]) {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(limit(title, 256))
    .setTimestamp();
  for (const field of fields.slice(0, 25)) {
    embed.addFields({
      name: limit(field.name, 256),
      value: limit(field.value || 'Not available', 1024),
      ...(field.inline === undefined ? {} : { inline: field.inline })
    });
  }
  return embed;
}

async function resolveLoggingChannel(
  guild: Guild,
  channelId: string
): Promise<GuildTextBasedChannel | null> {
  let channel;
  try {
    channel = await guild.channels.fetch(channelId);
  } catch (error) {
    if (!isUnknownChannel(error)) throw error;
    logger.warn('Configured server log channel no longer exists', {
      guildId: guild.id,
      channelId
    });
    return null;
  }
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    logger.warn('Configured server log channel is unavailable or not a text channel', {
      guildId: guild.id,
      channelId
    });
    return null;
  }

  const botMember = guild.members.me;
  if (botMember) {
    const permissions = channel.permissionsFor(botMember);
    if (!permissions?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks
    ])) {
      logger.warn('Server log delivery skipped because SPARTIAN lacks channel permissions', {
        guildId: guild.id,
        channelId
      });
      return null;
    }
  }

  return channel;
}

export async function isLoggingChannelReady(guild: Guild, channelId: string): Promise<boolean> {
  return (await resolveLoggingChannel(guild, channelId)) !== null;
}

async function sendToConfiguredChannel(
  guild: Guild,
  channelId: string,
  title: string,
  fields: ServerLogField[]
): Promise<boolean> {
  const channel = await resolveLoggingChannel(guild, channelId);
  if (!channel) return false;
  try {
    await channel.send({
      embeds: [formatEmbed(title, fields)],
      allowedMentions: { parse: [] }
    });
    return true;
  } catch (error) {
    logger.error('Server log delivery failed', {
      guildId: guild.id,
      channelId,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

export async function publishServerLog(
  guild: Guild,
  category: LoggingCategory,
  eventKey: string,
  title: string,
  fields: ServerLogField[],
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  const database = dependencies.database ?? getDatabase();
  const configuration = getLoggingConfiguration(database, guild.id);
  if (!configuration.enabled) return 'disabled';
  if (!configuration.categories[category]) return 'category-disabled';
  if (!configuration.channelId) return 'unconfigured';

  const now = (dependencies.now ?? Date.now)();
  const deduper = dependencies.deduper ?? sharedDeduper;
  if (!deduper.claim(guild.id, eventKey, now)) return 'duplicate';
  const sent = await sendToConfiguredChannel(guild, configuration.channelId, title, fields);
  return sent ? 'sent' : 'unavailable';
}

export async function sendLoggingTest(
  guild: Guild,
  eventKey: string,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  const configuration = getLoggingConfiguration(dependencies.database ?? getDatabase(), guild.id);
  if (!configuration.channelId) return 'unconfigured';
  const now = (dependencies.now ?? Date.now)();
  const deduper = dependencies.deduper ?? sharedDeduper;
  if (!deduper.claim(guild.id, `test:${eventKey}`, now)) return 'duplicate';
  const sent = await sendToConfiguredChannel(guild, configuration.channelId, 'SPARTIAN logging test', [
    { name: 'Server', value: guild.name },
    { name: 'Status', value: 'SPARTIAN can send server log embeds to this channel.' }
  ]);
  return sent ? 'sent' : 'unavailable';
}

export async function logModerationCase(
  guild: Guild,
  input: {
    action: string;
    targetId: string;
    moderatorId: string;
    caseId: number;
  },
  dependencies: ServerLogDependencies = {}
): Promise<void> {
  const category: LoggingCategory = ['ban', 'unban', 'softban'].includes(input.action)
    ? 'bans'
    : 'moderation';
  try {
    await publishServerLog(
      guild,
      category,
      `moderation-case:${input.caseId}`,
      `SPARTIAN moderation: ${input.action}`,
      [
        { name: 'Target ID', value: input.targetId, inline: true },
        { name: 'Moderator ID', value: input.moderatorId, inline: true },
        { name: 'Case', value: `#${input.caseId}`, inline: true }
      ],
      dependencies
    );
  } catch (error) {
    logger.error('Moderation case could not be written to server logs', {
      guildId: guild.id,
      caseId: input.caseId,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

export function logMemberJoin(
  member: Pick<GuildMember, 'guild' | 'user'>,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  return publishServerLog(member.guild, 'member_joins', `member-join:${member.user.id}`, 'Member joined', [
    { name: 'Member ID', value: member.user.id }
  ], dependencies);
}

export function logMemberLeave(
  member: Pick<GuildMember, 'guild' | 'user'>,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  return publishServerLog(member.guild, 'member_leaves', `member-leave:${member.user.id}`, 'Member left', [
    { name: 'Member ID', value: member.user.id }
  ], dependencies);
}

export function logBanEvent(
  ban: GuildBan,
  operation: 'ban' | 'unban',
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  return publishServerLog(
    ban.guild,
    'bans',
    `guild-ban:${operation}:${ban.user.id}`,
    operation === 'ban' ? 'Member banned' : 'Member unbanned',
    [{ name: 'Member ID', value: ban.user.id }],
    dependencies
  );
}

export function logMessageEdit(
  oldMessage: Message | PartialMessage,
  newMessage: Message,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  const guild = newMessage.guild;
  if (!guild) return Promise.resolve(undefined);
  const editVersion = newMessage.editedTimestamp ?? 'unknown';
  return publishServerLog(
    guild,
    'message_edits',
    `message-edit:${newMessage.id}:${editVersion}`,
    'Message edited',
    [
      { name: 'Author ID', value: newMessage.author?.id ?? oldMessage.author?.id ?? 'Unknown', inline: true },
      { name: 'Channel ID', value: newMessage.channelId, inline: true },
      { name: 'Message ID', value: newMessage.id, inline: true }
    ],
    dependencies
  );
}

export function logMessageDelete(
  message: Message | PartialMessage,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  const guild = message.guild;
  if (!guild) return Promise.resolve(undefined);
  return publishServerLog(
    guild,
    'message_deletions',
    `message-delete:${message.id}`,
    'Message deleted',
    [
      { name: 'Author ID', value: message.author?.id ?? 'Unavailable', inline: true },
      { name: 'Channel ID', value: message.channelId, inline: true },
      { name: 'Message ID', value: message.id, inline: true }
    ],
    dependencies
  );
}

export async function logBulkMessageDelete(
  messages: ReadonlyCollection<string, Message<true> | PartialMessage<true>>,
  channel: GuildTextBasedChannel,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  const guild = channel.guild;
  const database = dependencies.database ?? getDatabase();
  const configuration = getLoggingConfiguration(database, guild.id);
  if (!configuration.enabled || !configuration.categories.bulk_deletions || !configuration.channelId) {
    return undefined;
  }

  const now = (dependencies.now ?? Date.now)();
  const deduper = dependencies.deduper ?? sharedDeduper;
  const messageIds = [...messages.keys()].filter(messageId =>
    deduper.claim(guild.id, `message-delete:${messageId}`, now)
  );
  if (messageIds.length === 0) return 'duplicate';
  return publishServerLog(
    guild,
    'bulk_deletions',
    `bulk-delete:${channel.id}:${messageIds.slice().sort().join(',')}`,
    'Bulk message deletion',
    [
      { name: 'Channel ID', value: channel.id, inline: true },
      { name: 'Deleted count', value: String(messageIds.length), inline: true }
    ],
    { ...dependencies, database, deduper, now: () => now }
  );
}

export function logNicknameChange(
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  if (oldMember.nickname === newMember.nickname) return Promise.resolve(undefined);
  return publishServerLog(
    newMember.guild,
    'nicknames',
    `nickname:${newMember.id}:${oldMember.nickname ?? ''}:${newMember.nickname ?? ''}`,
    'Member nickname changed',
    [{ name: 'Member ID', value: newMember.id }],
    dependencies
  );
}

function roleDescription(role: Role): ServerLogField[] {
  return [
    { name: 'Role', value: role.name, inline: true },
    { name: 'Role ID', value: role.id, inline: true }
  ];
}

export function logRoleCreate(role: Role, dependencies: ServerLogDependencies = {}): Promise<ServerLogResult> {
  return publishServerLog(
    role.guild,
    'role_changes',
    `role-create:${role.id}`,
    'Role created',
    roleDescription(role),
    dependencies
  );
}

export function logRoleDelete(role: Role, dependencies: ServerLogDependencies = {}): Promise<ServerLogResult> {
  return publishServerLog(
    role.guild,
    'role_changes',
    `role-delete:${role.id}`,
    'Role deleted',
    roleDescription(role),
    dependencies
  );
}

export function logRoleUpdate(
  oldRole: Role,
  newRole: Role,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  if (
    oldRole.name === newRole.name
    && oldRole.color === newRole.color
    && oldRole.hoist === newRole.hoist
    && oldRole.mentionable === newRole.mentionable
    && oldRole.position === newRole.position
    && oldRole.permissions.bitfield === newRole.permissions.bitfield
  ) return Promise.resolve(undefined);
  return publishServerLog(
    newRole.guild,
    'role_changes',
    `role-update:${newRole.id}:${newRole.name}:${newRole.color}:${newRole.hoist}:${newRole.mentionable}:${newRole.position}:${newRole.permissions.bitfield}`,
    'Role updated',
    roleDescription(newRole),
    dependencies
  );
}

function channelFields(channel: { id: string; name: string; type: number }): ServerLogField[] {
  return [
    { name: 'Channel', value: channel.name, inline: true },
    { name: 'Channel ID', value: channel.id, inline: true },
    { name: 'Type', value: String(channel.type), inline: true }
  ];
}

export function logChannelCreate(
  channel: { guild: Guild; id: string; name: string; type: number },
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  return publishServerLog(
    channel.guild,
    'channel_changes',
    `channel-create:${channel.id}`,
    'Channel created',
    channelFields(channel),
    dependencies
  );
}

export function logChannelDelete(
  channel: { guild: Guild; id: string; name: string; type: number },
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult> {
  return publishServerLog(
    channel.guild,
    'channel_changes',
    `channel-delete:${channel.id}`,
    'Channel deleted',
    channelFields(channel),
    dependencies
  );
}

export function logChannelUpdate(
  oldChannel: { guild?: Guild; id: string; name: string; type: number },
  newChannel: { guild?: Guild; id: string; name: string; type: number },
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  const guild = newChannel.guild ?? oldChannel.guild;
  if (!guild || channelFingerprint(oldChannel) === channelFingerprint(newChannel)) {
    return Promise.resolve(undefined);
  }
  return publishServerLog(
    guild,
    'channel_changes',
    `channel-update:${newChannel.id}:${channelFingerprint(newChannel)}`,
    'Channel updated',
    [
      { name: 'Previous channel', value: oldChannel.name, inline: true },
      { name: 'Current channel', value: newChannel.name, inline: true },
      { name: 'Channel ID', value: newChannel.id, inline: true }
    ],
    dependencies
  );
}

function channelFingerprint(channel: { id: string; name: string; type: number }): string {
  const snapshot = channel as typeof channel & {
    parentId?: string | null;
    position?: number;
    rateLimitPerUser?: number | null;
    nsfw?: boolean;
    bitrate?: number | null;
    userLimit?: number;
    permissionOverwrites?: {
      cache?: {
        values(): Iterable<{
          id: string;
          type: number;
          allow: { bitfield: bigint };
          deny: { bitfield: bigint };
        }>;
      };
    };
  };
  const overwrites = snapshot.permissionOverwrites?.cache
    ? [...snapshot.permissionOverwrites.cache.values()]
      .map(overwrite => [
        overwrite.id,
        overwrite.type,
        overwrite.allow.bitfield.toString(),
        overwrite.deny.bitfield.toString()
      ].join(':'))
      .sort()
    : [];
  return JSON.stringify({
    id: snapshot.id,
    name: snapshot.name,
    type: snapshot.type,
    parentId: snapshot.parentId,
    position: snapshot.position,
    rateLimitPerUser: snapshot.rateLimitPerUser,
    nsfw: snapshot.nsfw,
    bitrate: snapshot.bitrate,
    userLimit: snapshot.userLimit,
    overwrites
  });
}

export function logAuditAction(
  entry: {
    id: string;
    action: AuditLogEvent;
    targetId: string | null;
    executorId: string | null;
    changes: Array<{ key: string }> | null;
  },
  guild: Guild,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  if (entry.executorId && entry.executorId === guild.client.user?.id) return Promise.resolve(undefined);

  let category: LoggingCategory;
  let title: string;
  if (entry.action === AuditLogEvent.MemberKick) {
    category = 'moderation';
    title = 'Member kicked';
  } else if (
    entry.action === AuditLogEvent.MemberUpdate
    && entry.changes?.some(change => change.key === 'communication_disabled_until')
  ) {
    category = 'moderation';
    title = 'Member timeout updated';
  } else {
    return Promise.resolve(undefined);
  }

  return publishServerLog(
    guild,
    category,
    `audit:${entry.id}`,
    title,
    [
      { name: 'Target ID', value: entry.targetId ?? 'Unavailable', inline: true },
      { name: 'Executor ID', value: entry.executorId ?? 'Unavailable', inline: true }
    ],
    dependencies
  );
}

export function logVoiceStateChange(
  oldState: VoiceState,
  newState: VoiceState,
  dependencies: ServerLogDependencies = {}
): Promise<ServerLogResult | undefined> {
  const guild = newState.guild ?? oldState.guild;
  const oldChannel = oldState.channelId;
  const newChannel = newState.channelId;
  if (!guild || oldChannel === newChannel) return Promise.resolve(undefined);

  let title: string;
  if (!oldChannel && newChannel) title = 'Member joined a voice channel';
  else if (oldChannel && !newChannel) title = 'Member left a voice channel';
  else title = 'Member moved voice channels';

  return publishServerLog(
    guild,
    'voice',
    `voice:${newState.id}:${oldChannel ?? 'none'}:${newChannel ?? 'none'}:${newState.sessionId ?? ''}`,
    title,
    [
      { name: 'Member ID', value: newState.id, inline: true },
      { name: 'Previous channel ID', value: oldChannel ?? 'None', inline: true },
      { name: 'New channel ID', value: newChannel ?? 'None', inline: true }
    ],
    dependencies
  );
}
