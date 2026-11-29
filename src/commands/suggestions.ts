import {
  ChannelType,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type GuildBasedChannel
} from 'discord.js';
import { config } from '../config.js';
import {
  attachSuggestionMessage,
  createSuggestion,
  decideSuggestion,
  failSuggestionPosting,
  getDatabase,
  getSuggestion,
  getSuggestionConfiguration,
  getSuggestionVoteCounts,
  listSuggestionHistory,
  updateSuggestionConfiguration
} from '../database/index.js';
import { errorLogDetails } from '../error-details.js';
import { logger } from '../logger.js';
import {
  createSuggestionEmbed,
  createSuggestionVoteComponents
} from '../suggestions/handler.js';
import { requireManageGuild } from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

const textChannelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

export function isSuggestionStaff(input: {
  isGuildOwner: boolean;
  hasManageGuild: boolean;
  configuredRoleId: string | null;
  memberRoleIds: Iterable<string>;
}): boolean {
  if (input.isGuildOwner || input.hasManageGuild) return true;
  if (!input.configuredRoleId) return false;
  for (const roleId of input.memberRoleIds) {
    if (roleId === input.configuredRoleId) return true;
  }
  return false;
}

async function suggestionChannelReady(
  guild: NonNullable<Parameters<SpartianCommand['execute']>[0]['guild']>,
  channel: GuildBasedChannel
): Promise<boolean> {
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) return false;
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  return channel.permissionsFor(botMember)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ReadMessageHistory
  ]) ?? false;
}

async function authorizedStaff(
  interaction: Parameters<SpartianCommand['execute']>[0],
  staffRoleId: string | null
): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    return false;
  }

  if (interaction.user.id === interaction.guild.ownerId
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const member = await interaction.guild.members.fetch(interaction.user.id);
  if (isSuggestionStaff({
    isGuildOwner: false,
    hasManageGuild: false,
    configuredRoleId: staffRoleId,
    memberRoleIds: member.roles.cache.keys()
  })) return true;

  await interaction.reply({
    content: staffRoleId
      ? 'You need the configured suggestion staff role, Manage Server, or server ownership to review suggestions.'
      : 'Only a server owner or member with Manage Server can review suggestions until a staff role is configured.',
    ephemeral: true
  });
  return false;
}

async function updateSuggestionPost(
  guild: NonNullable<Parameters<SpartianCommand['execute']>[0]['guild']>,
  suggestionId: number
): Promise<boolean> {
  const database = getDatabase();
  const suggestion = getSuggestion(database, suggestionId);
  if (!suggestion?.message_id) return false;
  const channel = await guild.channels.fetch(suggestion.channel_id);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return false;
  const message = await channel.messages.fetch(suggestion.message_id);
  const votes = getSuggestionVoteCounts(database, suggestionId);
  await message.edit({
    embeds: [createSuggestionEmbed(suggestion, votes)],
    components: [],
    allowedMentions: { parse: [] }
  });
  return true;
}

export const suggestCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Submit an idea to this server’s suggestion channel.')
    .addStringOption(option => option
      .setName('message')
      .setDescription('The suggestion to submit.')
      .setMinLength(1)
      .setMaxLength(2000)
      .setRequired(true)),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: 'Suggestions can only be submitted in a server.', ephemeral: true });
      return;
    }
    const database = getDatabase();
    const configuration = getSuggestionConfiguration(database, interaction.guild.id);
    if (!configuration.channelId) {
      await interaction.reply({
        content: 'Suggestions are not set up yet. Ask a server administrator to run /suggestion setup.',
        ephemeral: true
      });
      return;
    }
    const channel = await interaction.guild.channels.fetch(configuration.channelId);
    if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
      await interaction.reply({
        content: 'The configured suggestions channel is unavailable. Ask an administrator to run /suggestion setup again.',
        ephemeral: true
      });
      return;
    }
    if (!await suggestionChannelReady(interaction.guild, channel)) {
      await interaction.reply({
        content: 'SPARTIAN needs View Channel, Send Messages, Embed Links, and Read Message History in the configured suggestions channel.',
        ephemeral: true
      });
      return;
    }

    const content = interaction.options.getString('message', true).trim();
    if (!content) {
      await interaction.reply({ content: 'A suggestion cannot be blank.', ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const suggestionId = createSuggestion(database, {
      guildId: interaction.guild.id,
      channelId: channel.id,
      authorUserId: interaction.user.id,
      anonymous: configuration.anonymous,
      content
    });

    const votes = { up: 0, down: 0 };
    let message: Awaited<ReturnType<typeof channel.send>>;
    try {
      message = await channel.send({
        embeds: [createSuggestionEmbed(getSuggestion(database, suggestionId)!, votes)],
        components: createSuggestionVoteComponents(suggestionId, votes),
        allowedMentions: { parse: [] }
      });
    } catch (error) {
      failSuggestionPosting(database, suggestionId);
      logger.error('Suggestion post failed', {
        commandName: interaction.commandName,
        guildId: interaction.guild.id,
        suggestionId,
        channelId: channel.id,
        ...errorLogDetails(error, config.token)
      });
      await interaction.editReply(`Discord could not post suggestion #${suggestionId}. It has been saved as unposted; ask a server administrator to check SPARTIAN’s channel permissions.`);
      return;
    }
    if (!attachSuggestionMessage(database, suggestionId, message.id)) {
      logger.error('Suggestion post could not be linked to its persistent record', {
        guildId: interaction.guild.id,
        suggestionId,
        channelId: channel.id,
        messageId: message.id
      });
      await interaction.editReply(`Suggestion #${suggestionId} was posted, but its persistent record could not be linked. Please notify a server administrator.`);
      return;
    }
    await interaction.editReply(`Your suggestion was submitted as **#${suggestionId}** in <#${channel.id}>.`);
  }
};

export const suggestionCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('suggestion')
    .setDescription('Configure, review, and look up server suggestions.')
    .addSubcommand(subcommand => subcommand
      .setName('setup')
      .setDescription('Set the dedicated public suggestions channel.')
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Text channel where suggestions will be posted.')
        .addChannelTypes(...textChannelTypes)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription('View or update suggestion staff and anonymity settings.')
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Change the dedicated suggestions channel.')
        .addChannelTypes(...textChannelTypes))
      .addBooleanOption(option => option.setName('clear_channel').setDescription('Remove the configured suggestions channel.'))
      .addRoleOption(option => option.setName('staff_role').setDescription('Role allowed to approve and reject suggestions.'))
      .addBooleanOption(option => option.setName('clear_staff_role').setDescription('Remove the suggestion staff role.'))
      .addBooleanOption(option => option.setName('anonymous').setDescription('Hide submitter identities on public suggestion posts.')))
    .addSubcommand(subcommand => subcommand
      .setName('approve')
      .setDescription('Approve a pending suggestion.')
      .addIntegerOption(option => option.setName('id').setDescription('Suggestion number.').setMinValue(1).setRequired(true))
      .addStringOption(option => option.setName('reason').setDescription('Public decision note.').setMaxLength(500)))
    .addSubcommand(subcommand => subcommand
      .setName('reject')
      .setDescription('Reject a pending suggestion.')
      .addIntegerOption(option => option.setName('id').setDescription('Suggestion number.').setMinValue(1).setRequired(true))
      .addStringOption(option => option.setName('reason').setDescription('Public decision note.').setMaxLength(500)))
    .addSubcommand(subcommand => subcommand
      .setName('status')
      .setDescription('Look up a suggestion and its review history.')
      .addIntegerOption(option => option.setName('id').setDescription('Suggestion number.').setMinValue(1).setRequired(true))),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    const guild = interaction.guild!;
    const database = getDatabase();
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'setup') {
      if (!await requireManageGuild(interaction)) return;
      const selected = interaction.options.getChannel('channel', true);
      const channel = await guild.channels.fetch(selected.id);
      if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
        await interaction.reply({ content: 'Choose an available server text or announcement channel.', ephemeral: true });
        return;
      }
      if (!await suggestionChannelReady(guild, channel)) {
        await interaction.reply({
          content: 'SPARTIAN needs View Channel, Send Messages, Embed Links, and Read Message History in the selected channel.',
          ephemeral: true
        });
        return;
      }
      updateSuggestionConfiguration(database, guild.id, { channelId: channel.id });
      await interaction.reply({
        content: `Suggestions will be posted in <#${channel.id}>. Use /suggestion config to set a staff role and anonymous mode.`,
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'config') {
      if (!await requireManageGuild(interaction)) return;
      const current = getSuggestionConfiguration(database, guild.id);
      const selectedChannel = interaction.options.getChannel('channel');
      const clearChannel = interaction.options.getBoolean('clear_channel') === true;
      const staffRole = interaction.options.getRole('staff_role');
      const clearStaffRole = interaction.options.getBoolean('clear_staff_role') === true;
      const anonymous = interaction.options.getBoolean('anonymous');
      const hasUpdate = selectedChannel !== null || clearChannel || staffRole !== null
        || clearStaffRole || anonymous !== null;

      if (!hasUpdate) {
        await interaction.reply({
          embeds: [new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('SPARTIAN suggestion settings')
            .addFields(
              { name: 'Channel', value: current.channelId ? `<#${current.channelId}>` : 'Not set', inline: true },
              { name: 'Staff role', value: current.staffRoleId ? `<@&${current.staffRoleId}>` : 'Not set', inline: true },
              { name: 'Anonymous submissions', value: current.anonymous ? 'Enabled' : 'Disabled', inline: true }
            )],
          allowedMentions: { parse: [] },
          ephemeral: true
        });
        return;
      }
      if ((selectedChannel && clearChannel) || (staffRole && clearStaffRole)) {
        await interaction.reply({ content: 'Choose either a value or its matching clear option, not both.', ephemeral: true });
        return;
      }
      if (staffRole && staffRole.id === guild.id) {
        await interaction.reply({ content: 'The suggestion staff role cannot be @everyone.', ephemeral: true });
        return;
      }
      let channelId: string | null | undefined;
      if (selectedChannel) {
        const channel = await guild.channels.fetch(selectedChannel.id);
        if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
          await interaction.reply({ content: 'Choose an available server text or announcement channel.', ephemeral: true });
          return;
        }
        if (!await suggestionChannelReady(guild, channel)) {
          await interaction.reply({
            content: 'SPARTIAN needs View Channel, Send Messages, Embed Links, and Read Message History in the selected channel.',
            ephemeral: true
          });
          return;
        }
        channelId = channel.id;
      } else if (clearChannel) {
        channelId = null;
      }
      const updated = updateSuggestionConfiguration(database, guild.id, {
        ...(channelId !== undefined ? { channelId } : {}),
        ...(staffRole ? { staffRoleId: staffRole.id } : {}),
        ...(clearStaffRole ? { staffRoleId: null } : {}),
        ...(anonymous !== null ? { anonymous } : {})
      });
      await interaction.reply({
        content: `Suggestion settings updated. Channel: ${updated.channelId ? `<#${updated.channelId}>` : 'not set'}; staff role: ${updated.staffRoleId ? `<@&${updated.staffRoleId}>` : 'not set'}; anonymous: ${updated.anonymous ? 'on' : 'off'}.`,
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    if (subcommand === 'status') {
      const suggestionId = interaction.options.getInteger('id', true);
      const suggestion = getSuggestion(database, suggestionId);
      if (!suggestion || suggestion.guild_id !== guild.id) {
        await interaction.reply({ content: `Suggestion #${suggestionId} was not found in this server.`, ephemeral: true });
        return;
      }
      if (suggestion.status === 'unposted' && suggestion.author_user_id !== interaction.user.id) {
        const configuration = getSuggestionConfiguration(database, guild.id);
        if (!await authorizedStaff(interaction, configuration.staffRoleId)) return;
      }
      const votes = getSuggestionVoteCounts(database, suggestion.id);
      const history = listSuggestionHistory(database, suggestion.id);
      let postAvailable = false;
      if (suggestion.message_id) {
        try {
          const channel = await guild.channels.fetch(suggestion.channel_id);
          if (channel && (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)) {
            await channel.messages.fetch(suggestion.message_id);
            postAvailable = true;
          }
        } catch (error) {
          if (error instanceof DiscordAPIError && (error.code === 10003 || error.code === 10008)) {
            postAvailable = false;
          } else {
            throw error;
          }
        }
      }
      const historyLines = history.slice(-8).map(event => {
        const label: Record<string, string> = {
          created: 'Submitted',
          posted: 'Posted',
          posting_failed: 'Post failed',
          approved: 'Approved',
          rejected: 'Rejected',
          vote_up: 'Upvote recorded',
          vote_down: 'Downvote recorded'
        };
        const actor = event.action === 'created' && suggestion.anonymous
          ? ''
          : event.action === 'approved' || event.action === 'rejected'
            ? ` by <@${event.actor_user_id}>`
            : '';
        const details = event.action === 'approved' || event.action === 'rejected'
          ? ` — ${event.details || 'No reason provided'}`
          : '';
        return `• ${label[event.action] ?? event.action}${actor}${details} · <t:${Math.floor(new Date(event.created_at).getTime() / 1000)}:R>`;
      });
      const authorLine = suggestion.anonymous
        ? 'Anonymous'
        : `<@${suggestion.author_user_id}>`;
      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle(`Suggestion #${suggestion.id}`)
          .setDescription(suggestion.content)
          .addFields(
            { name: 'Status', value: suggestion.status, inline: true },
            { name: 'Submitted by', value: authorLine, inline: true },
            { name: 'Votes', value: `👍 ${votes.up}  ·  👎 ${votes.down}`, inline: true },
            { name: 'Public post', value: postAvailable ? `<#${suggestion.channel_id}> — available` : 'Unavailable or not posted', inline: false },
            { name: 'History', value: historyLines.join('\n').slice(0, 1024) || 'No history recorded.' }
          )],
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    const isApproval = subcommand === 'approve';
    const suggestionId = interaction.options.getInteger('id', true);
    const suggestion = getSuggestion(database, suggestionId);
    if (!suggestion || suggestion.guild_id !== guild.id) {
      await interaction.reply({ content: `Suggestion #${suggestionId} was not found in this server.`, ephemeral: true });
      return;
    }
    const configuration = getSuggestionConfiguration(database, guild.id);
    if (!await authorizedStaff(interaction, configuration.staffRoleId)) return;
    const reason = (interaction.options.getString('reason') ?? '').trim();
    const decision = isApproval ? 'approved' : 'rejected';
    if (!decideSuggestion(database, suggestion.id, guild.id, interaction.user.id, decision, reason)) {
      await interaction.reply({
        content: `Suggestion #${suggestionId} is no longer pending and cannot be reviewed again.`,
        ephemeral: true
      });
      return;
    }

    let updatedPost = false;
    try {
      updatedPost = await updateSuggestionPost(guild, suggestion.id);
    } catch (error) {
      logger.error('Suggestion decision was saved but the public post could not be updated', {
        commandName: interaction.commandName,
        guildId: guild.id,
        suggestionId: suggestion.id,
        moderatorId: interaction.user.id,
        ...errorLogDetails(error, config.token)
      });
    }
    await interaction.reply({
      content: `Suggestion #${suggestion.id} was ${decision}${updatedPost ? ' and the public post was updated.' : ', but its public post was unavailable or could not be updated.'}`,
      ephemeral: true
    });
  }
};
