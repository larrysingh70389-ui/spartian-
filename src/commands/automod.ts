import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import {
  getAutoModSettings,
  getDatabase,
  listAutoModExemptions,
  setAutoModExemption,
  updateAutoModSettings,
  type AutoModPunishment
} from '../database/index.js';
import { parseDomainList, parseProhibitedWords } from '../automod/validation.js';
import type { SpartianCommand } from './types.js';

function summary(settings: ReturnType<typeof getAutoModSettings>): string {
  return [
    `Overall: ${settings.enabled ? 'enabled' : 'disabled'}`,
    `Spam: ${settings.spamEnabled ? `enabled (${settings.spamThreshold} messages / ${settings.spamWindowSeconds}s)` : 'disabled'}`,
    `Links: ${settings.linksEnabled ? 'enabled' : 'disabled'}; allowlist: ${settings.allowedDomains.join(', ') || 'none'}; blocklist: ${settings.blockedDomains.join(', ') || 'none'}`,
    `Prohibited words: ${settings.wordsEnabled ? 'enabled' : 'disabled'}; configured words: ${settings.prohibitedWords.length}`,
    `Caps: ${settings.capsEnabled ? `enabled (${Math.round(settings.capsRatio * 100)}% / ${settings.capsMinLength} letters)` : 'disabled'}`,
    `Mentions: ${settings.mentionsEnabled ? `enabled (threshold ${settings.mentionThreshold})` : 'disabled'}`,
    `Punishment: ${settings.punishment}${settings.punishment === 'timeout' ? ` (${settings.timeoutSeconds}s)` : ''}`,
    `Log channel: ${settings.logChannelId ?? 'not configured'}`
  ].join('\n');
}

function normalizeTextList(
  interaction: Parameters<SpartianCommand['execute']>[0],
  optionName: string,
  parser: (value: string) => string[]
): string[] | undefined {
  const raw = interaction.options.getString(optionName);
  if (raw === null) return undefined;
  return parser(raw);
}

export const automodCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure SPARTIAN automatic moderation.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('enable')
      .setDescription('Enable configured AutoMod rules in this server.'))
    .addSubcommand(subcommand => subcommand
      .setName('disable')
      .setDescription('Disable AutoMod in this server.'))
    .addSubcommand(subcommand => subcommand
      .setName('status')
      .setDescription('View AutoMod settings and current status.'))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription('View settings or configure the AutoMod log channel.')
      .addChannelOption(option => option
        .setName('log_channel')
        .setDescription('Channel for AutoMod action notifications')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption(option => option
        .setName('clear_log_channel')
        .setDescription('Remove the configured AutoMod log channel')))
    .addSubcommand(subcommand => subcommand
      .setName('spam')
      .setDescription('Configure repeated-message detection.')
      .addBooleanOption(option => option.setName('enabled').setDescription('Enable spam detection').setRequired(true))
      .addIntegerOption(option => option.setName('threshold').setDescription('Messages required within the window').setMinValue(2).setMaxValue(20))
      .addIntegerOption(option => option.setName('window_seconds').setDescription('Detection window in seconds').setMinValue(2).setMaxValue(60)))
    .addSubcommand(subcommand => subcommand
      .setName('links')
      .setDescription('Configure link allowlists and blocklists.')
      .addBooleanOption(option => option.setName('enabled').setDescription('Enable link filtering').setRequired(true))
      .addStringOption(option => option.setName('allowlist').setDescription('Comma-separated allowed domains; use none to clear').setMaxLength(1000))
      .addStringOption(option => option.setName('blocklist').setDescription('Comma-separated blocked domains; use none to clear').setMaxLength(1000)))
    .addSubcommand(subcommand => subcommand
      .setName('words')
      .setDescription('Configure prohibited words.')
      .addBooleanOption(option => option.setName('enabled').setDescription('Enable prohibited-word filtering').setRequired(true))
      .addStringOption(option => option.setName('words').setDescription('Comma-separated words or phrases; use none to clear').setMaxLength(1000)))
    .addSubcommand(subcommand => subcommand
      .setName('caps')
      .setDescription('Configure excessive-capitalization detection.')
      .addBooleanOption(option => option.setName('enabled').setDescription('Enable caps detection').setRequired(true))
      .addNumberOption(option => option.setName('ratio').setDescription('Uppercase-letter ratio from 0.5 to 1').setMinValue(0.5).setMaxValue(1))
      .addIntegerOption(option => option.setName('min_length').setDescription('Minimum number of letters').setMinValue(4).setMaxValue(100)))
    .addSubcommand(subcommand => subcommand
      .setName('mentions')
      .setDescription('Configure excessive-mention detection.')
      .addBooleanOption(option => option.setName('enabled').setDescription('Enable mention detection').setRequired(true))
      .addIntegerOption(option => option.setName('threshold').setDescription('Mention count that triggers a rule').setMinValue(2).setMaxValue(20)))
    .addSubcommand(subcommand => subcommand
      .setName('exemptions')
      .setDescription('Add or remove exempt roles and channels.')
      .addStringOption(option => option
        .setName('operation')
        .setDescription('Add, remove, or list exemptions')
        .addChoices(
          { name: 'Add', value: 'add' },
          { name: 'Remove', value: 'remove' },
          { name: 'List', value: 'list' }
        )
        .setRequired(true))
      .addStringOption(option => option
        .setName('target_type')
        .setDescription('Type of exemption')
        .addChoices({ name: 'Role', value: 'role' }, { name: 'Channel', value: 'channel' }))
      .addRoleOption(option => option.setName('role').setDescription('Role to exempt'))
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Text channel to exempt')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand(subcommand => subcommand
      .setName('punishment')
      .setDescription('Configure the action taken when an AutoMod rule triggers.')
      .addStringOption(option => option
        .setName('action')
        .setDescription('Action to take')
        .addChoices(
          { name: 'Warn', value: 'warn' },
          { name: 'Delete message', value: 'delete' },
          { name: 'Timeout', value: 'timeout' }
        )
        .setRequired(true))
      .addIntegerOption(option => option.setName('timeout_seconds').setDescription('Timeout duration when action is timeout').setMinValue(5).setMaxValue(2419200))),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'You need Manage Server permission to configure AutoMod.', ephemeral: true });
      return;
    }

    const database = getDatabase();
    const guildId = interaction.guild.id;
    const current = getAutoModSettings(database, guildId);
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'enable' || subcommand === 'disable') {
      const settings = updateAutoModSettings(database, {
        ...current,
        enabled: subcommand === 'enable'
      });
      await interaction.reply({
        content: `AutoMod is now ${settings.enabled ? 'enabled' : 'disabled'}.\n${summary(settings)}`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'status') {
      await interaction.reply({ content: summary(current), ephemeral: true });
      return;
    }

    if (subcommand === 'config') {
      const logChannel = interaction.options.getChannel('log_channel');
      const clearLogChannel = interaction.options.getBoolean('clear_log_channel') ?? false;
      if (logChannel && clearLogChannel) {
        await interaction.reply({ content: 'Choose a log channel or clear the current one, not both.', ephemeral: true });
        return;
      }
      if (!logChannel && !clearLogChannel) {
        await interaction.reply({ content: summary(current), ephemeral: true });
        return;
      }
      const settings = updateAutoModSettings(database, {
        ...current,
        logChannelId: clearLogChannel ? null : logChannel!.id
      });
      await interaction.reply({
        content: `AutoMod log channel ${clearLogChannel ? 'cleared' : `set to ${logChannel!.id}`}.`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'spam') {
      const settings = updateAutoModSettings(database, {
        ...current,
        spamEnabled: interaction.options.getBoolean('enabled', true),
        spamThreshold: interaction.options.getInteger('threshold') ?? current.spamThreshold,
        spamWindowSeconds: interaction.options.getInteger('window_seconds') ?? current.spamWindowSeconds
      });
      await interaction.reply({
        content: `Spam detection ${settings.spamEnabled ? 'enabled' : 'disabled'} (${settings.spamThreshold} messages / ${settings.spamWindowSeconds}s).`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'links') {
      let allowedDomains: string[] | undefined;
      let blockedDomains: string[] | undefined;
      try {
        allowedDomains = normalizeTextList(interaction, 'allowlist', parseDomainList);
        blockedDomains = normalizeTextList(interaction, 'blocklist', parseDomainList);
      } catch (error) {
        await interaction.reply({
          content: error instanceof Error ? error.message : 'The domain list is invalid.',
          ephemeral: true
        });
        return;
      }
      const settings = updateAutoModSettings(database, {
        ...current,
        linksEnabled: interaction.options.getBoolean('enabled', true),
        ...(allowedDomains ? { allowedDomains } : {}),
        ...(blockedDomains ? { blockedDomains } : {})
      });
      await interaction.reply({
        content: `Link filtering ${settings.linksEnabled ? 'enabled' : 'disabled'}.\nAllowlist: ${settings.allowedDomains.join(', ') || 'none'}\nBlocklist: ${settings.blockedDomains.join(', ') || 'none'}`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'words') {
      let prohibitedWords: string[] | undefined;
      try {
        prohibitedWords = normalizeTextList(interaction, 'words', parseProhibitedWords);
      } catch (error) {
        await interaction.reply({
          content: error instanceof Error ? error.message : 'The word list is invalid.',
          ephemeral: true
        });
        return;
      }
      const settings = updateAutoModSettings(database, {
        ...current,
        wordsEnabled: interaction.options.getBoolean('enabled', true),
        ...(prohibitedWords ? { prohibitedWords } : {})
      });
      await interaction.reply({
        content: `Prohibited-word filtering ${settings.wordsEnabled ? 'enabled' : 'disabled'}; ${settings.prohibitedWords.length} word(s) configured.`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'caps') {
      const settings = updateAutoModSettings(database, {
        ...current,
        capsEnabled: interaction.options.getBoolean('enabled', true),
        capsRatio: interaction.options.getNumber('ratio') ?? current.capsRatio,
        capsMinLength: interaction.options.getInteger('min_length') ?? current.capsMinLength
      });
      await interaction.reply({
        content: `Caps detection ${settings.capsEnabled ? 'enabled' : 'disabled'} (${Math.round(settings.capsRatio * 100)}% uppercase / ${settings.capsMinLength} letters).`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'mentions') {
      const settings = updateAutoModSettings(database, {
        ...current,
        mentionsEnabled: interaction.options.getBoolean('enabled', true),
        mentionThreshold: interaction.options.getInteger('threshold') ?? current.mentionThreshold
      });
      await interaction.reply({
        content: `Mention detection ${settings.mentionsEnabled ? 'enabled' : 'disabled'} (threshold ${settings.mentionThreshold}).`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'exemptions') {
      const operation = interaction.options.getString('operation', true);
      if (operation === 'list') {
        const exemptions = listAutoModExemptions(database, guildId);
        const content = exemptions.length === 0
          ? 'No AutoMod exemptions are configured.'
          : `AutoMod exemptions:\n${exemptions.map(exemption =>
            `${exemption.entity_type}: ${exemption.entity_id}`
          ).join('\n')}`;
        await interaction.reply({ content, ephemeral: true });
        return;
      }
      if (operation !== 'add' && operation !== 'remove') {
        await interaction.reply({ content: 'Choose add, remove, or list.', ephemeral: true });
        return;
      }
      const rawTargetType = interaction.options.getString('target_type');
      if (rawTargetType !== 'role' && rawTargetType !== 'channel') {
        await interaction.reply({ content: 'Choose whether the exemption target is a role or channel.', ephemeral: true });
        return;
      }
      const targetType = rawTargetType;
      const role = interaction.options.getRole('role');
      const channel = interaction.options.getChannel('channel');
      const targetId = targetType === 'role' ? role?.id : channel?.id;
      if (!targetId || (targetType === 'role' && channel) || (targetType === 'channel' && role)) {
        await interaction.reply({ content: 'Select exactly one target matching the chosen exemption type.', ephemeral: true });
        return;
      }
      const changed = setAutoModExemption(database, {
        guildId,
        entityType: targetType,
        entityId: targetId,
        moderatorUserId: interaction.user.id,
        operation
      });
      if (!changed) {
        await interaction.reply({
          content: operation === 'add' ? 'That exemption already exists.' : 'That exemption was not found.',
          ephemeral: true
        });
        return;
      }
      await interaction.reply({
        content: `AutoMod exemption ${operation === 'add' ? 'added' : 'removed'} for ${targetType} ${targetId}.`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'punishment') {
      const rawPunishment = interaction.options.getString('action', true);
      if (rawPunishment !== 'warn' && rawPunishment !== 'delete' && rawPunishment !== 'timeout') {
        await interaction.reply({ content: 'Choose warn, delete, or timeout.', ephemeral: true });
        return;
      }
      const punishment: AutoModPunishment = rawPunishment;
      const timeoutSeconds = interaction.options.getInteger('timeout_seconds');
      const settings = updateAutoModSettings(database, {
        ...current,
        punishment,
        timeoutSeconds: timeoutSeconds ?? current.timeoutSeconds
      });
      await interaction.reply({
        content: `AutoMod punishment set to ${settings.punishment}${settings.punishment === 'timeout' ? ` (${settings.timeoutSeconds}s)` : ''}.`,
        ephemeral: true
      });
      return;
    }

    throw new Error(`Unsupported AutoMod subcommand: ${subcommand}`);
  }
};
