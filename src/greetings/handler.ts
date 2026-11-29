import {
  ChannelType,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
  type MessageCreateOptions
} from 'discord.js';
import type Database from 'better-sqlite3';
import {
  getDatabase,
  getGreetingSettings,
  type GreetingKind,
  type GreetingSettings
} from '../database/index.js';
import { logger } from '../logger.js';

export interface GreetingVariables {
  username: string;
  server: string;
  memberCount: number;
  userId?: string;
}

export type GreetingDeliveryResult = 'sent' | 'disabled' | 'unconfigured' | 'unavailable';
type GreetingMember = Pick<GuildMember, 'guild' | 'user'>;

const defaultTemplates: Record<GreetingKind, string> = {
  welcome: '{userMention} welcome to Sparta! 🛡️\n\nWe\'re glad to have you here. Have fun!',
  goodbye: '{username} has left {server}. We now have {memberCount} members.'
};

export function renderGreetingTemplate(template: string, variables: GreetingVariables): string {
  return template.replace(/\{(username|server|memberCount|userMention)\}/g, (_match, variable: string) => {
    if (variable === 'username') return variables.username;
    if (variable === 'server') return variables.server;
    if (variable === 'userMention') return variables.userId ? `<@${variables.userId}>` : '';
    return String(variables.memberCount);
  });
}

export function createGreetingPayload(
  kind: GreetingKind,
  settings: GreetingSettings,
  variables: GreetingVariables
): MessageCreateOptions {
  const content = renderGreetingTemplate(
    settings.messageTemplate ?? defaultTemplates[kind],
    variables
  );
  const allowedMentions = kind === 'welcome' && variables.userId
    ? { parse: [] as const, users: [variables.userId] }
    : { parse: [] as const };
  if (!settings.embedEnabled && !settings.imageUrl) {
    return { content, allowedMentions };
  }

  const embed = new EmbedBuilder()
    .setColor(kind === 'welcome' ? 0x57f287 : 0x747f8d)
    .setTitle(kind === 'welcome' ? 'Welcome to Sparta' : `Goodbye from ${variables.server}`)
    .setDescription(content)
    .setTimestamp();
  if (settings.imageUrl) embed.setImage(settings.imageUrl);
  return {
    ...(kind === 'welcome' && variables.userId ? { content: `<@${variables.userId}>` } : {}),
    embeds: [embed],
    allowedMentions
  };
}

function isUnknownChannel(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === 10003;
}

export async function deliverGreeting(
  guild: Guild,
  kind: GreetingKind,
  settings: GreetingSettings,
  variables: GreetingVariables
): Promise<GreetingDeliveryResult> {
  if (!settings.enabled) return 'disabled';
  if (!settings.channelId) return 'unconfigured';

  let channel;
  try {
    channel = await guild.channels.fetch(settings.channelId);
  } catch (error) {
    if (!isUnknownChannel(error)) throw error;
    logger.warn(`${kind} channel no longer exists`, {
      guildId: guild.id,
      channelId: settings.channelId
    });
    return 'unavailable';
  }

  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    logger.warn(`${kind} channel is unavailable or not a text channel`, {
      guildId: guild.id,
      channelId: settings.channelId
    });
    return 'unavailable';
  }

  const botMember = guild.members.me;
  if (botMember) {
    const permissions = channel.permissionsFor(botMember);
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
      logger.warn(`${kind} delivery skipped because SPARTIAN cannot view or send in the channel`, {
        guildId: guild.id,
        channelId: channel.id
      });
      return 'unavailable';
    }
    if ((settings.embedEnabled || settings.imageUrl) && !permissions.has(PermissionFlagsBits.EmbedLinks)) {
      logger.warn(`${kind} delivery skipped because SPARTIAN cannot embed links in the channel`, {
        guildId: guild.id,
        channelId: channel.id
      });
      return 'unavailable';
    }
  }

  await channel.send(createGreetingPayload(kind, settings, variables));
  return 'sent';
}

async function handleMemberGreeting(
  member: GreetingMember,
  kind: GreetingKind,
  database?: Database.Database
): Promise<void> {
  const settings = getGreetingSettings(database ?? getDatabase(), member.guild.id, kind);
  const result = await deliverGreeting(member.guild, kind, settings, {
    username: member.user.username,
    server: member.guild.name,
    memberCount: member.guild.memberCount,
    userId: member.user.id
  });
  if (result === 'unconfigured' && settings.enabled) {
    logger.warn(`${kind} is enabled without a destination channel`, { guildId: member.guild.id });
  }
}

export function handleMemberWelcome(member: GreetingMember, database?: Database.Database): Promise<void> {
  return handleMemberGreeting(member, 'welcome', database);
}

export function handleMemberGoodbye(member: GreetingMember, database?: Database.Database): Promise<void> {
  return handleMemberGreeting(member, 'goodbye', database);
}
