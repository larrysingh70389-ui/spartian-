import type {
  ChatInputCommandInteraction,
  Guild,
  GuildMember,
  PermissionResolvable
} from 'discord.js';
import { DiscordAPIError } from 'discord.js';

export async function deferModerationReply(
  interaction: ChatInputCommandInteraction
): Promise<void> {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true });
  }
}

export async function respondModerationPrivately(
  interaction: ChatInputCommandInteraction,
  content: string
): Promise<void> {
  const response = { content, allowedMentions: { parse: [] as const } };
  if (interaction.deferred) {
    await interaction.editReply(response);
  } else if (interaction.replied) {
    await interaction.followUp({ ...response, ephemeral: true });
  } else {
    await interaction.reply({ ...response, ephemeral: true });
  }
}

export async function requireModerationPermission(
  interaction: ChatInputCommandInteraction,
  permission: PermissionResolvable
): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guild) {
    await respondModerationPrivately(interaction, 'This command can only be used in a server.');
    return false;
  }
  if (!interaction.memberPermissions?.has(permission)) {
    await respondModerationPrivately(interaction, 'You do not have permission to use this moderation command.');
    return false;
  }
  if (!interaction.appPermissions.has(permission)) {
    await respondModerationPrivately(interaction, 'SPARTIAN is missing the required server permission.');
    return false;
  }
  return true;
}

export function moderatorCanTarget(
  moderator: GuildMember,
  target: GuildMember,
  guildOwnerId: string
): boolean {
  if (moderator.id === target.id) return false;
  if (moderator.id === guildOwnerId) return true;
  return target.roles.highest.comparePositionTo(moderator.roles.highest) < 0;
}

export async function fetchMemberIfPresent(guild: Guild, userId: string): Promise<GuildMember | null> {
  const cachedMember = guild.members.cache.get(userId);
  if (cachedMember) return cachedMember;

  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === 10007) return null;
    throw error;
  }
}

export async function requireTargetBelowModerator(
  interaction: ChatInputCommandInteraction,
  target: GuildMember
): Promise<boolean> {
  const guild = interaction.guild;
  if (!guild) {
    await respondModerationPrivately(interaction, 'This command can only be used in a server.');
    return false;
  }

  const moderator = await guild.members.fetch(interaction.user.id);
  if (moderatorCanTarget(moderator, target, guild.ownerId)) return true;

  await respondModerationPrivately(interaction, 'You cannot moderate yourself or a member with an equal or higher role.');
  return false;
}
