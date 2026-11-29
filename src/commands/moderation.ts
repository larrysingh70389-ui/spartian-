import {
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import { config } from '../config.js';
import { getDatabase, getModerationCase, getModerationStats, listModerationCases, listWarnings, recordModerationCase, revokeWarning } from '../database/index.js';
import { errorLogDetails } from '../error-details.js';
import { logger } from '../logger.js';
import { logModerationCase } from '../logging/handler.js';
import { requireOwner } from './authorization.js';
import {
  deferModerationReply,
  fetchMemberIfPresent,
  requireModerationPermission,
  requireTargetBelowModerator,
  respondModerationPrivately
} from './moderation-utils.js';
import type { SpartianCommand } from './types.js';

const fallbackReason = 'No reason provided';
const snowflakePattern = /^\d{17,20}$/;

function commandReason(interaction: Parameters<SpartianCommand['execute']>[0], required = false): string {
  return (interaction.options.getString('reason', required) ?? fallbackReason).slice(0, 500);
}

function logFailure(
  interaction: Parameters<SpartianCommand['execute']>[0],
  action: string,
  targetId: string,
  error: unknown
): void {
  logger.error('Moderation action failed', {
    action,
    command: interaction.commandName,
    guildId: interaction.guildId,
    moderatorId: interaction.user.id,
    targetId,
    ...errorLogDetails(error, config.token)
  });
}

async function applyWithCase<T>(
  interaction: Parameters<SpartianCommand['execute']>[0],
  entry: {
    action: Parameters<typeof recordModerationCase>[1]['action'];
    targetId: string;
    targetType?: 'user' | 'channel' | 'guild';
    reason: string;
  },
  operation: () => Promise<T>,
  successMessage: (result: T, caseId: number) => string,
  failureMessage = 'The moderation action could not be completed.'
): Promise<void> {
  await deferModerationReply(interaction);

  let result: T;
  try {
    result = await operation();
  } catch (error) {
    logFailure(interaction, entry.action, entry.targetId, error);
    await interaction.editReply(failureMessage);
    return;
  }

  let caseId: number;
  try {
    caseId = recordModerationCase(getDatabase(), {
      guildId: interaction.guildId!,
      targetId: entry.targetId,
      ...(entry.targetType ? { targetType: entry.targetType } : {}),
      moderatorUserId: interaction.user.id,
      action: entry.action,
      reason: entry.reason
    });
  } catch (error) {
    logFailure(interaction, `${entry.action}:case-save`, entry.targetId, error);
    await interaction.editReply('The Discord action completed, but its moderation case could not be saved. Please notify a server administrator.');
    return;
  }

  if (['kick', 'timeout', 'untimeout'].includes(entry.action)) {
    await logModerationCase(interaction.guild!, {
      action: entry.action,
      targetId: entry.targetId,
      moderatorId: interaction.user.id,
      caseId
    });
  }
  await interaction.editReply(successMessage(result, caseId));
}

export const banCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Owner-only: ban a user from this server.')
    .addUserOption(option => option.setName('user').setDescription('User to ban').setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for the ban').setMaxLength(500)),
  async execute(interaction) {
    if (!await requireOwner(interaction)) return;
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.BanMembers)) return;
    const user = interaction.options.getUser('user', true);
    const reason = commandReason(interaction);
    if (user.id === interaction.user.id || user.id === interaction.client.user.id) {
      await interaction.reply({ content: 'You cannot ban yourself or SPARTIAN.', ephemeral: true });
      return;
    }

    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (target) {
      if (!await requireTargetBelowModerator(interaction, target)) return;
      if (!target.bannable) {
        await respondModerationPrivately(interaction, 'SPARTIAN cannot ban this member because of role hierarchy or missing permissions.');
        return;
      }
    }

    await applyWithCase(
      interaction,
      { action: 'ban', targetId: user.id, reason },
      () => interaction.guild!.members.ban(user.id, { reason }),
      (_result, caseId) => `Banned user ${user.id}. Case #${caseId}.`
    );
  }
};

export const kickCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Owner-only: kick a member from this server.')
    .addUserOption(option => option.setName('user').setDescription('Member to kick').setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    if (!await requireOwner(interaction)) return;
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.KickMembers)) return;
    const user = interaction.options.getUser('user', true);
    const reason = commandReason(interaction);
    if (user.id === interaction.user.id || user.id === interaction.client.user.id) {
      await interaction.reply({ content: 'You cannot kick yourself or SPARTIAN.', ephemeral: true });
      return;
    }
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;
    if (!target.kickable) {
      await respondModerationPrivately(interaction, 'SPARTIAN cannot kick this member because of role hierarchy or missing permissions.');
      return;
    }

    await applyWithCase(
      interaction,
      { action: 'kick', targetId: user.id, reason },
      () => target.kick(reason),
      (_result, caseId) => `Kicked member ${user.id}. Case #${caseId}.`
    );
  }
};

export const timeoutCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Timeout a member for a number of minutes.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option.setName('user').setDescription('Member to timeout').setRequired(true))
    .addIntegerOption(option => option.setName('minutes').setDescription('1–40320 minutes').setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const user = interaction.options.getUser('user', true);
    const minutes = interaction.options.getInteger('minutes', true);
    const reason = commandReason(interaction);
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;
    if (!target.moderatable) {
      await respondModerationPrivately(interaction, 'SPARTIAN cannot timeout this member because of role hierarchy or missing permissions.');
      return;
    }

    await applyWithCase(
      interaction,
      { action: 'timeout', targetId: user.id, reason },
      () => target.timeout(minutes * 60_000, reason),
      (_result, caseId) => `Timed out member ${user.id} for ${minutes} minute(s). Case #${caseId}.`
    );
  }
};

export const unbanCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Unban a user by their Discord ID.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption(option => option.setName('user_id').setDescription('Discord user ID').setMinLength(17).setMaxLength(20).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for the unban').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.BanMembers)) return;
    const userId = interaction.options.getString('user_id', true);
    if (!snowflakePattern.test(userId)) {
      await interaction.reply({ content: 'Enter a valid Discord user ID.', ephemeral: true });
      return;
    }
    const reason = commandReason(interaction, true);
    await applyWithCase(
      interaction,
      { action: 'unban', targetId: userId, reason },
      () => interaction.guild!.members.unban(userId, reason),
      (_result, caseId) => `Unbanned user ${userId}. Case #${caseId}.`
    );
  }
};

export const untimeoutCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Remove a member’s active timeout.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option.setName('user').setDescription('Member to untimeout').setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const user = interaction.options.getUser('user', true);
    const reason = commandReason(interaction, true);
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;
    if (!target.moderatable) {
      await respondModerationPrivately(interaction, 'SPARTIAN cannot remove this timeout because of role hierarchy or missing permissions.');
      return;
    }

    await applyWithCase(
      interaction,
      { action: 'untimeout', targetId: user.id, reason },
      () => target.timeout(null, reason),
      (_result, caseId) => `Removed the timeout for member ${user.id}. Case #${caseId}.`
    );
  }
};

export const warnCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Issue a persistent warning to a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option.setName('user').setDescription('Member to warn').setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for the warning').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const user = interaction.options.getUser('user', true);
    const reason = commandReason(interaction, true);
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;

    try {
      const caseId = recordModerationCase(getDatabase(), {
        guildId: interaction.guildId!,
        targetId: user.id,
        moderatorUserId: interaction.user.id,
        action: 'warn',
        reason
      });
      await logModerationCase(interaction.guild!, {
        action: 'warn',
        targetId: user.id,
        moderatorId: interaction.user.id,
        caseId
      });
      await respondModerationPrivately(interaction, `Warning recorded for ${user.id}. Case #${caseId}.`);
    } catch (error) {
      logFailure(interaction, 'warn', user.id, error);
      await respondModerationPrivately(interaction, 'The warning could not be saved.');
    }
  }
};

export const warningsCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('View a member’s active warnings.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option.setName('user').setDescription('Member whose warnings to view').setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const user = interaction.options.getUser('user', true);
    const warnings = listWarnings(getDatabase(), interaction.guildId!, user.id);
    const content = warnings.length === 0
      ? `No active warnings for ${user.id}.`
      : `Active warnings for ${user.id}:\n${warnings.slice(0, 10).map(warning =>
        `#${warning.case_id} — ${warning.reason.slice(0, 120)}`
      ).join('\n')}`;
    await respondModerationPrivately(interaction, content);
  }
};

export const unwarnCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('unwarn')
    .setDescription('Revoke an active warning by its case ID.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addIntegerOption(option => option.setName('case_id').setDescription('Warning case ID').setMinValue(1).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for revoking the warning').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const caseId = interaction.options.getInteger('case_id', true);
    const reason = commandReason(interaction, true);
    const warningCase = getModerationCase(getDatabase(), interaction.guildId!, caseId);
    if (!warningCase || warningCase.action !== 'warn' || warningCase.target_type !== 'user') {
      await interaction.reply({ content: 'No active warning was found for that case ID.', ephemeral: true });
      return;
    }
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, warningCase.target_id);
    if (target && !await requireTargetBelowModerator(interaction, target)) return;
    const removalCaseId = revokeWarning(
      getDatabase(),
      interaction.guildId!,
      caseId,
      interaction.user.id,
      reason
    );
    if (!removalCaseId) {
      await respondModerationPrivately(interaction, 'That warning has already been revoked or does not exist.');
      return;
    }
    await logModerationCase(interaction.guild!, {
      action: 'unwarn',
      targetId: warningCase.target_id,
      moderatorId: interaction.user.id,
      caseId: removalCaseId
    });
    await respondModerationPrivately(interaction, `Warning #${caseId} revoked. Removal case #${removalCaseId}.`);
  }
};

export const clearCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Delete up to 100 recent messages in this channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option => option.setName('amount').setDescription('Number of recent messages').setMinValue(1).setMaxValue(100).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for clearing messages').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ManageMessages)) return;
    const channel = interaction.channel;
    if (!channel || !('bulkDelete' in channel) || typeof channel.bulkDelete !== 'function') {
      await interaction.reply({ content: 'This command requires a text channel that supports bulk deletion.', ephemeral: true });
      return;
    }
    const amount = interaction.options.getInteger('amount', true);
    const reason = commandReason(interaction, true);
    await applyWithCase(
      interaction,
      { action: 'clear', targetId: channel.id, targetType: 'channel', reason },
      () => channel.bulkDelete(amount, true),
      (deleted, caseId) => `Deleted ${deleted.size} recent message(s). Case #${caseId}.`
    );
  }
};

export const purgeCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('purge')
    .setDescription('Delete recent messages from a specific member in this channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(option => option.setName('user').setDescription('Member whose messages to delete').setRequired(true))
    .addIntegerOption(option => option.setName('amount').setDescription('Maximum messages to inspect').setMinValue(1).setMaxValue(100).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for purging messages').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ManageMessages)) return;
    const channel = interaction.channel;
    if (!channel || !('messages' in channel) || !('bulkDelete' in channel)) {
      await interaction.reply({ content: 'This command requires a text channel that supports message deletion.', ephemeral: true });
      return;
    }
    const user = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    const reason = commandReason(interaction, true);
    await applyWithCase(
      interaction,
      { action: 'purge', targetId: channel.id, targetType: 'channel', reason: `${reason} (user ${user.id})` },
      async () => {
        const messages = await channel.messages.fetch({ limit: amount });
        const fromUser = messages.filter(message => message.author.id === user.id);
        return channel.bulkDelete(fromUser, true);
      },
      (deleted, caseId) => `Deleted ${deleted.size} recent message(s) from ${user.id}. Case #${caseId}.`
    );
  }
};

export const softbanCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('softban')
    .setDescription('Ban and immediately unban a member to remove their recent messages.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(option => option.setName('user').setDescription('Member to softban').setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason for the softban').setMinLength(1).setMaxLength(500).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.BanMembers)) return;
    const user = interaction.options.getUser('user', true);
    const reason = commandReason(interaction, true);
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;
    if (!target.bannable) {
      await respondModerationPrivately(interaction, 'SPARTIAN cannot ban this member because of role hierarchy or missing permissions.');
      return;
    }
    await applyWithCase(
      interaction,
      { action: 'softban', targetId: user.id, reason },
      async () => {
        await interaction.guild!.members.ban(user.id, { reason: `Softban: ${reason}`, deleteMessageSeconds: 7 * 24 * 60 * 60 });
        await interaction.guild!.members.unban(user.id, reason);
      },
      (_result, caseId) => `Softbanned member ${user.id}. Case #${caseId}.`,
      'The softban did not complete. If the ban step succeeded, the user may still be banned; check the audit log.'
    );
  }
};

export const nicknameCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('nickname')
    .setDescription('Set a member’s server nickname.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .addUserOption(option => option.setName('user').setDescription('Member whose nickname to change').setRequired(true))
    .addStringOption(option => option.setName('nickname').setDescription('New nickname').setMinLength(1).setMaxLength(32).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ManageNicknames)) return;
    const user = interaction.options.getUser('user', true);
    const nickname = interaction.options.getString('nickname', true);
    const reason = commandReason(interaction);
    await deferModerationReply(interaction);
    const target = await fetchMemberIfPresent(interaction.guild!, user.id);
    if (!target) {
      await respondModerationPrivately(interaction, 'That user is not a member of this server.');
      return;
    }
    if (!await requireTargetBelowModerator(interaction, target)) return;
    if (!target.manageable) {
      await respondModerationPrivately(interaction, 'SPARTIAN cannot change this member’s nickname because of role hierarchy or missing permissions.');
      return;
    }
    await applyWithCase(
      interaction,
      { action: 'nickname', targetId: user.id, reason },
      () => target.setNickname(nickname, reason),
      (_result, caseId) => `Nickname updated for ${user.id}. Case #${caseId}.`
    );
  }
};

async function channelPermissionCommand(
  interaction: Parameters<SpartianCommand['execute']>[0],
  action: 'lock' | 'unlock'
): Promise<void> {
  if (!await requireModerationPermission(interaction, PermissionFlagsBits.ManageChannels)) return;
  const channel = interaction.channel;
  if (!channel || !('permissionOverwrites' in channel)) {
    await respondModerationPrivately(interaction, 'This command requires a server channel.');
    return;
  }
  const reason = commandReason(interaction);
  const permissionValue = action === 'lock' ? false : null;
  await applyWithCase(
    interaction,
    { action, targetId: channel.id, targetType: 'channel', reason },
    () => channel.permissionOverwrites.edit(interaction.guild!.roles.everyone, { SendMessages: permissionValue }),
    (_result, caseId) => `${action === 'lock' ? 'Locked' : 'Unlocked'} this channel. Case #${caseId}.`
  );
}

export const lockCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Prevent members from sending messages in this channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    await channelPermissionCommand(interaction, 'lock');
  }
};

export const unlockCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Remove the channel’s send-message lock.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    await channelPermissionCommand(interaction, 'unlock');
  }
};

export const slowmodeCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Set the channel slowmode in seconds.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption(option => option.setName('seconds').setDescription('0 disables slowmode; maximum 6 hours').setMinValue(0).setMaxValue(21600).setRequired(true))
    .addStringOption(option => option.setName('reason').setDescription('Reason').setMaxLength(500)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ManageChannels)) return;
    const channel = interaction.channel;
    if (!channel || !('setRateLimitPerUser' in channel) || typeof channel.setRateLimitPerUser !== 'function') {
      await interaction.reply({ content: 'This command requires a server text channel.', ephemeral: true });
      return;
    }
    const seconds = interaction.options.getInteger('seconds', true);
    const reason = commandReason(interaction);
    await applyWithCase(
      interaction,
      { action: 'slowmode', targetId: channel.id, targetType: 'channel', reason: `${reason} (slowmode ${seconds}s)` },
      () => channel.setRateLimitPerUser(seconds, reason),
      (_result, caseId) => `Slowmode set to ${seconds} second(s). Case #${caseId}.`
    );
  }
};

export const modlogsCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('modlogs')
    .setDescription('View recent moderation cases for a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option.setName('user').setDescription('Member whose cases to view').setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const user = interaction.options.getUser('user', true);
    const cases = listModerationCases(getDatabase(), interaction.guildId!, user.id, 10);
    const content = cases.length === 0
      ? `No moderation cases found for ${user.id}.`
      : `Recent cases for ${user.id}:\n${cases.map(entry =>
        `#${entry.id} ${entry.action} — ${entry.reason.slice(0, 100)}`
      ).join('\n')}`;
    await respondModerationPrivately(interaction, content);
  }
};

export const modstatsCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('modstats')
    .setDescription('View moderation case totals for this server.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const stats = getModerationStats(getDatabase(), interaction.guildId!);
    const content = stats.length === 0
      ? 'No moderation cases have been recorded in this server.'
      : `Moderation case totals:\n${stats.map(entry => `${entry.action}: ${entry.count}`).join('\n')}`;
    await respondModerationPrivately(interaction, content);
  }
};

export const caseCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('case')
    .setDescription('View a moderation case by its ID.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addIntegerOption(option => option.setName('case_id').setDescription('Case ID').setMinValue(1).setRequired(true)),
  async execute(interaction) {
    if (!await requireModerationPermission(interaction, PermissionFlagsBits.ModerateMembers)) return;
    const caseId = interaction.options.getInteger('case_id', true);
    const entry = getModerationCase(getDatabase(), interaction.guildId!, caseId);
    if (!entry) {
      await respondModerationPrivately(interaction, 'That case was not found in this server.');
      return;
    }
    await respondModerationPrivately(interaction, [
        `Case #${entry.id} — ${entry.action}`,
        `Target: ${entry.target_id} (${entry.target_type})`,
        `Moderator: ${entry.moderator_user_id}`,
        `Reason: ${entry.reason}`,
        `Created: ${entry.created_at}`
      ].join('\n'));
  }
};
