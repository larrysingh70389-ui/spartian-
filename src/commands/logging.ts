import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import {
  getDatabase,
  getLoggingConfiguration,
  loggingCategoryNames,
  setLoggingCategory,
  updateLoggingSettings
} from '../database/index.js';
import { isLoggingChannelReady, sendLoggingTest } from '../logging/handler.js';
import { requireManageGuild } from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

const categoryLabels: Record<typeof loggingCategoryNames[number], string> = {
  member_joins: 'Member joins',
  member_leaves: 'Member leaves',
  message_edits: 'Message edits',
  message_deletions: 'Message deletions',
  bulk_deletions: 'Bulk deletions',
  role_changes: 'Role changes',
  channel_changes: 'Channel changes',
  bans: 'Bans and unbans',
  nicknames: 'Nickname changes',
  moderation: 'Moderation actions',
  voice: 'Voice changes'
};

export const loggingCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('logging')
    .setDescription('Configure SPARTIAN server event logging.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('enable')
      .setDescription('Enable configured server event logging.'))
    .addSubcommand(subcommand => subcommand
      .setName('disable')
      .setDescription('Disable server event logging.'))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription('View or update the log channel and event categories.')
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Text channel where server logs should be sent.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption(option => option
        .setName('clear_channel')
        .setDescription('Remove the configured logging channel.'))
      .addStringOption(option => option
        .setName('category')
        .setDescription('Event category to enable or disable.')
        .addChoices(...loggingCategoryNames.map(category => ({
          name: categoryLabels[category],
          value: category
        }))))
      .addBooleanOption(option => option
        .setName('enabled')
        .setDescription('Enable or disable the selected event category.')))
    .addSubcommand(subcommand => subcommand
      .setName('test')
      .setDescription('Send a test embed to the configured logging channel.')),
  async execute(interaction) {
    if (!await requireManageGuild(interaction)) return;
    const guild = interaction.guild!;
    const database = getDatabase();
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'enable') {
      const current = getLoggingConfiguration(database, guild.id);
      if (!current.channelId) {
        await interaction.reply({
          content: 'Configure a logging channel with /logging config before enabling logs.',
          ephemeral: true
        });
        return;
      }
      if (!await isLoggingChannelReady(guild, current.channelId)) {
        await interaction.reply({
          content: 'SPARTIAN cannot access the configured logging channel or lacks View Channel, Send Messages, or Embed Links permission.',
          ephemeral: true
        });
        return;
      }
      const botMember = guild.members.me ?? await guild.members.fetchMe();
      const auditNote = botMember.permissions.has(PermissionFlagsBits.ViewAuditLog)
        ? ''
        : ' Grant SPARTIAN View Audit Log to capture moderation actions performed by other moderators.';
      updateLoggingSettings(database, guild.id, { enabled: true });
      await interaction.reply({
        content: `Server event logging is enabled.${auditNote}`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'disable') {
      updateLoggingSettings(database, guild.id, { enabled: false });
      await interaction.reply({ content: 'Server event logging is disabled.', ephemeral: true });
      return;
    }

    const current = getLoggingConfiguration(database, guild.id);
    if (subcommand === 'test') {
      if (!current.channelId) {
        await interaction.reply({
          content: 'Configure a logging channel with /logging config before testing.',
          ephemeral: true
        });
        return;
      }
      const result = await sendLoggingTest(guild, interaction.id);
      await interaction.reply({
        content: result === 'sent'
          ? `Logging test sent to <#${current.channelId}>.`
          : 'SPARTIAN cannot access the configured logging channel or lacks the required permissions.',
        ephemeral: true
      });
      return;
    }

    const selectedChannel = interaction.options.getChannel('channel');
    const clearChannel = interaction.options.getBoolean('clear_channel') === true;
    const rawCategory = interaction.options.getString('category');
    const category = rawCategory === null
      ? null
      : loggingCategoryNames.find(supportedCategory => supportedCategory === rawCategory);
    if (rawCategory !== null && category === undefined) {
      await interaction.reply({ content: 'Choose a supported logging category.', ephemeral: true });
      return;
    }
    const selectedCategory = category ?? null;
    const categoryEnabled = interaction.options.getBoolean('enabled');
    const hasUpdate = selectedChannel !== null || clearChannel || selectedCategory !== null || categoryEnabled !== null;

    if (!hasUpdate) {
      const categorySummary = loggingCategoryNames
        .map(name => `${categoryLabels[name]}: ${current.categories[name] ? 'On' : 'Off'}`)
        .join('\n');
      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle('SPARTIAN server logging')
          .addFields(
            { name: 'Enabled', value: current.enabled ? 'Yes' : 'No', inline: true },
            { name: 'Channel', value: current.channelId ? `<#${current.channelId}>` : 'Not set', inline: true },
            { name: 'Categories', value: categorySummary }
          )],
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    if ((selectedChannel && clearChannel) || ((selectedCategory === null) !== (categoryEnabled === null))) {
      await interaction.reply({
        content: 'Choose one channel action, and provide both category and enabled when changing a category.',
        ephemeral: true
      });
      return;
    }

    let channelId: string | null | undefined;
    if (selectedChannel) {
      const channel = await guild.channels.fetch(selectedChannel.id);
      if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
        await interaction.reply({ content: 'Choose an available server text or announcement channel.', ephemeral: true });
        return;
      }
      if (!await isLoggingChannelReady(guild, channel.id)) {
        await interaction.reply({
          content: 'SPARTIAN needs View Channel, Send Messages, and Embed Links permissions in that channel.',
          ephemeral: true
        });
        return;
      }
      channelId = channel.id;
    } else if (clearChannel) {
      channelId = null;
    }

    if (channelId !== undefined) updateLoggingSettings(database, guild.id, { channelId });
    if (selectedCategory !== null && categoryEnabled !== null) {
      setLoggingCategory(database, guild.id, selectedCategory, categoryEnabled);
    }

    await interaction.reply({ content: 'Server logging configuration updated.', ephemeral: true });
  }
};
