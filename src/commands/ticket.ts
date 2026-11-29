import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import {
  getDatabase,
  getTicketByChannel,
  getTicketConfiguration,
  updateTicketConfiguration
} from '../database/index.js';
import { createTicketPanelComponents, executeTicketAction } from '../tickets/handler.js';
import { requireManageGuild } from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

export const ticketCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Configure and manage private support tickets.')
    .addSubcommand(subcommand => subcommand
      .setName('setup')
      .setDescription('Create a private ticket category for this server.'))
    .addSubcommand(subcommand => subcommand
      .setName('panel')
      .setDescription('Post the persistent ticket creation panel.'))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription('View or update ticket roles, channels, owner, or ticket limit.')
      .addRoleOption(option => option.setName('staff_role').setDescription('Role allowed to view and manage tickets.'))
      .addBooleanOption(option => option.setName('clear_staff_role').setDescription('Remove the configured staff role.'))
      .addChannelOption(option => option
        .setName('category')
        .setDescription('Category under which private tickets are created.')
        .addChannelTypes(ChannelType.GuildCategory))
      .addBooleanOption(option => option.setName('clear_category').setDescription('Create tickets without a parent category.'))
      .addChannelOption(option => option
        .setName('log_channel')
        .setDescription('Private channel where ticket transcripts are delivered.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption(option => option.setName('clear_log_channel').setDescription('Remove the transcript log channel.'))
      .addUserOption(option => option.setName('owner').setDescription('Server owner notified by owner tickets.'))
      .addBooleanOption(option => option.setName('clear_owner').setDescription('Remove the configured owner user.'))
      .addIntegerOption(option => option
        .setName('max_open')
        .setDescription('Maximum open tickets per member (1–10).')
        .setMinValue(1)
        .setMaxValue(10)))
    .addSubcommand(subcommand => subcommand
      .setName('close')
      .setDescription('Close the ticket in this channel.'))
    .addSubcommand(subcommand => subcommand
      .setName('claim')
      .setDescription('Claim the ticket in this channel.'))
    .addSubcommand(subcommand => subcommand
      .setName('reopen')
      .setDescription('Reopen the ticket in this channel.'))
    .addSubcommand(subcommand => subcommand
      .setName('add')
      .setDescription('Add a participant to the ticket in this channel.')
      .addUserOption(option => option.setName('user').setDescription('User to add.').setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('remove')
      .setDescription('Remove a participant from the ticket in this channel.')
      .addUserOption(option => option.setName('user').setDescription('User to remove.').setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('transcript')
      .setDescription('Deliver this ticket transcript to the configured log channel.')),
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const database = getDatabase();

    if (subcommand === 'setup') {
      if (!await requireManageGuild(interaction)) return;
      const guild = interaction.guild!;
      const botMember = guild.members.me ?? await guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
        await interaction.reply({
          content: 'SPARTIAN needs Manage Channels permission to set up private tickets.',
          ephemeral: true
        });
        return;
      }
      const configuration = getTicketConfiguration(database, guild.id);
      let categoryId = configuration.categoryId;
      if (categoryId) {
        const category = await guild.channels.fetch(categoryId);
        if (!category || category.type !== ChannelType.GuildCategory) categoryId = null;
      }
      if (!categoryId) {
        const category = await guild.channels.create({
          name: 'tickets',
          type: ChannelType.GuildCategory,
          reason: 'SPARTIAN ticket setup'
        });
        categoryId = category.id;
        updateTicketConfiguration(database, guild.id, { categoryId });
      }
      await interaction.reply({
        content: `Ticket category is ready: <#${categoryId}>. Use /ticket config to set the staff role, transcript channel, owner, and per-user limit.`,
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'panel') {
      if (!await requireManageGuild(interaction)) return;
      const botMember = interaction.guild!.members.me ?? await interaction.guild!.members.fetchMe();
      const channelPermissions = interaction.channel && 'permissionsFor' in interaction.channel
        ? interaction.channel.permissionsFor(botMember)
        : null;
      if (!channelPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
        await interaction.reply({
          content: 'SPARTIAN needs View Channel and Send Messages permission here to post the ticket panel.',
          ephemeral: true
        });
        return;
      }
      if (!interaction.channel || !('send' in interaction.channel)) {
        await interaction.reply({ content: 'Use /ticket panel in a server text channel.', ephemeral: true });
        return;
      }
      await interaction.channel.send({
        content: 'Select an option below to create a private ticket.',
        components: createTicketPanelComponents(),
        allowedMentions: { parse: [] }
      });
      await interaction.reply({ content: 'Ticket panel posted.', ephemeral: true });
      return;
    }

    if (subcommand === 'config') {
      if (!await requireManageGuild(interaction)) return;
      const guild = interaction.guild!;
      const current = getTicketConfiguration(database, guild.id);
      const staffRole = interaction.options.getRole('staff_role');
      const clearStaffRole = interaction.options.getBoolean('clear_staff_role') === true;
      const category = interaction.options.getChannel('category');
      const clearCategory = interaction.options.getBoolean('clear_category') === true;
      const logChannel = interaction.options.getChannel('log_channel');
      const clearLogChannel = interaction.options.getBoolean('clear_log_channel') === true;
      const owner = interaction.options.getUser('owner');
      const clearOwner = interaction.options.getBoolean('clear_owner') === true;
      const maxOpen = interaction.options.getInteger('max_open');
      const updates = staffRole !== null || clearStaffRole || category !== null || clearCategory
        || logChannel !== null || clearLogChannel || owner !== null || clearOwner || maxOpen !== null;

      if (!updates) {
        await interaction.reply({
          embeds: [new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('SPARTIAN ticket settings')
            .addFields(
              { name: 'Staff role', value: current.staffRoleId ? `<@&${current.staffRoleId}>` : 'Not set', inline: true },
              { name: 'Ticket category', value: current.categoryId ? `<#${current.categoryId}>` : 'Not set', inline: true },
              { name: 'Transcript log', value: current.transcriptChannelId ? `<#${current.transcriptChannelId}>` : 'Not set', inline: true },
              { name: 'Owner', value: current.ownerUserId ? `<@${current.ownerUserId}>` : 'Not set', inline: true },
              { name: 'Max open per user', value: String(current.maxOpenPerUser), inline: true }
            )],
          allowedMentions: { parse: [] },
          ephemeral: true
        });
        return;
      }
      if ((staffRole && clearStaffRole) || (category && clearCategory) || (logChannel && clearLogChannel) || (owner && clearOwner)) {
        await interaction.reply({ content: 'Choose either a value or its matching clear option, not both.', ephemeral: true });
        return;
      }
      const botMember = guild.members.me ?? await guild.members.fetchMe();
      if (staffRole?.id === guild.id) {
        await interaction.reply({
          content: 'The ticket staff role cannot be @everyone; choose a dedicated staff role.',
          ephemeral: true
        });
        return;
      }
      if (category && category.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: 'Choose a server category channel.', ephemeral: true });
        return;
      }
      if (category && !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
        await interaction.reply({ content: 'SPARTIAN needs Manage Channels to create tickets under the selected category.', ephemeral: true });
        return;
      }
      if (logChannel) {
        const fetchedLogChannel = await guild.channels.fetch(logChannel.id);
        if (!fetchedLogChannel
          || (fetchedLogChannel.type !== ChannelType.GuildText && fetchedLogChannel.type !== ChannelType.GuildAnnouncement)) {
          await interaction.reply({ content: 'Choose an available server text or announcement channel.', ephemeral: true });
          return;
        }
        const channelPermissions = fetchedLogChannel.permissionsFor(botMember);
        if (!channelPermissions?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.AttachFiles
        ])) {
          await interaction.reply({
            content: 'SPARTIAN needs View Channel, Send Messages, and Attach Files in the transcript log channel.',
            ephemeral: true
          });
          return;
        }
      }
      const updated = updateTicketConfiguration(database, guild.id, {
        ...(staffRole ? { staffRoleId: staffRole.id } : {}),
        ...(clearStaffRole ? { staffRoleId: null } : {}),
        ...(category ? { categoryId: category.id } : {}),
        ...(clearCategory ? { categoryId: null } : {}),
        ...(logChannel ? { transcriptChannelId: logChannel.id } : {}),
        ...(clearLogChannel ? { transcriptChannelId: null } : {}),
        ...(owner ? { ownerUserId: owner.id } : {}),
        ...(clearOwner ? { ownerUserId: null } : {}),
        ...(maxOpen !== null ? { maxOpenPerUser: maxOpen } : {})
      });
      await interaction.reply({
        content: `Ticket settings updated. Maximum open tickets per user: ${updated.maxOpenPerUser}.`,
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'add' || subcommand === 'remove') {
      await executeTicketAction(interaction, subcommand, interaction.options.getUser('user', true).id);
      return;
    }
    if (subcommand === 'close' || subcommand === 'claim' || subcommand === 'reopen' || subcommand === 'transcript') {
      await executeTicketAction(interaction, subcommand);
      return;
    }
  }
};
