import {
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  type GuildBasedChannel,
  type NewsChannel,
  type TextChannel
} from 'discord.js';
import { config } from '../config.js';
import {
  attachGiveawayMessage,
  cancelGiveawayPosting,
  createGiveaway,
  finishGiveaway,
  getDatabase,
  getGiveaway,
  getGiveawayConfiguration,
  getGiveawayRoundWinners,
  listGiveaways,
  updateGiveawayConfiguration
} from '../database/index.js';
import { errorLogDetails } from '../error-details.js';
import { logger } from '../logger.js';
import {
  createGiveawayEmbed,
  createGiveawayEntryComponents,
  giveawayChannelReady,
  processGiveawayLifecycle,
  scheduleGiveawayExpiration
} from '../giveaways/handler.js';
import { requireManageGuild } from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

const textChannelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;
type GiveawayTextChannel = TextChannel | NewsChannel;

function isGiveawayChannel(channel: GuildBasedChannel | null): channel is GiveawayTextChannel {
  return channel?.type === ChannelType.GuildText || channel?.type === ChannelType.GuildAnnouncement;
}

export const giveawayCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Create and manage free server giveaways.')
    .addSubcommand(subcommand => subcommand
      .setName('start')
      .setDescription('Start a giveaway in the configured channel.')
      .addStringOption(option => option
        .setName('prize')
        .setDescription('The prize being given away.')
        .setMinLength(1)
        .setMaxLength(256)
        .setRequired(true))
      .addIntegerOption(option => option
        .setName('duration_minutes')
        .setDescription('How long entries stay open (minutes); defaults to the saved setting.')
        .setMinValue(1)
        .setMaxValue(10080))
      .addIntegerOption(option => option
        .setName('winners')
        .setDescription('Number of winners; defaults to the saved setting.')
        .setMinValue(1)
        .setMaxValue(20)))
    .addSubcommand(subcommand => subcommand
      .setName('end')
      .setDescription('End a giveaway early and select its winners.')
      .addIntegerOption(option => option.setName('id').setDescription('Giveaway ID.').setMinValue(1).setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('reroll')
      .setDescription('Select a new winner, avoiding previous winners when possible.')
      .addIntegerOption(option => option.setName('id').setDescription('Giveaway ID.').setMinValue(1).setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('list')
      .setDescription('List recent giveaways in this server.'))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription('View or update the giveaway channel and start defaults.')
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Dedicated channel for giveaway posts and results.')
        .addChannelTypes(...textChannelTypes))
      .addBooleanOption(option => option.setName('clear_channel').setDescription('Remove the configured giveaway channel.'))
      .addIntegerOption(option => option
        .setName('default_duration_minutes')
        .setDescription('Default giveaway duration (1–10,080 minutes).')
        .setMinValue(1)
        .setMaxValue(10080))
      .addIntegerOption(option => option
        .setName('default_winners')
        .setDescription('Default number of winners (1–20).')
        .setMinValue(1)
        .setMaxValue(20))),
  async execute(interaction) {
    if (!await requireManageGuild(interaction)) return;
    await interaction.deferReply({ ephemeral: true });
    const guild = interaction.guild!;
    const database = getDatabase();
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'config') {
      const current = getGiveawayConfiguration(database, guild.id);
      const selectedChannel = interaction.options.getChannel('channel');
      const clearChannel = interaction.options.getBoolean('clear_channel') === true;
      const duration = interaction.options.getInteger('default_duration_minutes');
      const winners = interaction.options.getInteger('default_winners');
      if (selectedChannel && clearChannel) {
        await interaction.editReply('Choose a channel or clear_channel, not both.');
        return;
      }
      if (!selectedChannel && !clearChannel && duration === null && winners === null) {
        await interaction.editReply({
          embeds: [new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('SPARTIAN giveaway settings')
            .addFields(
              { name: 'Channel', value: current.channelId ? `<#${current.channelId}>` : 'Not set', inline: true },
              { name: 'Default duration', value: `${current.defaultDurationMinutes} minutes`, inline: true },
              { name: 'Default winners', value: String(current.defaultWinnerCount), inline: true }
            )],
          allowedMentions: { parse: [] }
        });
        return;
      }
      let channelId: string | null | undefined;
      if (selectedChannel) {
        const channel = await guild.channels.fetch(selectedChannel.id);
        if (!isGiveawayChannel(channel)) {
          await interaction.editReply('Choose an available server text or announcement channel.');
          return;
        }
        if (!await giveawayChannelReady(guild, channel)) {
          await interaction.editReply({
            content: 'SPARTIAN needs View Channel, Send Messages, Embed Links, and Read Message History in the giveaway channel.'
          });
          return;
        }
        channelId = channel.id;
      } else if (clearChannel) {
        channelId = null;
      }
      const updated = updateGiveawayConfiguration(database, guild.id, {
        ...(channelId !== undefined ? { channelId } : {}),
        ...(duration !== null ? { defaultDurationMinutes: duration } : {}),
        ...(winners !== null ? { defaultWinnerCount: winners } : {})
      });
      await interaction.editReply({
        content: `Giveaway settings updated. Channel: ${updated.channelId ? `<#${updated.channelId}>` : 'not set'}; defaults: ${updated.defaultDurationMinutes} minutes, ${updated.defaultWinnerCount} winner${updated.defaultWinnerCount === 1 ? '' : 's'}.`,
        allowedMentions: { parse: [] }
      });
      return;
    }

    if (subcommand === 'start') {
      const configuration = getGiveawayConfiguration(database, guild.id);
      const prize = interaction.options.getString('prize', true).trim();
      const requestedDuration = interaction.options.getInteger('duration_minutes');
      const duration = requestedDuration ?? configuration.defaultDurationMinutes;
      const requestedWinnerCount = interaction.options.getInteger('winners');
      const winnerCount = requestedWinnerCount ?? configuration.defaultWinnerCount;

      if (!prize || prize.length > 256) {
        await interaction.editReply('Enter a prize between 1 and 256 characters.');
        return;
      }
      if (!Number.isInteger(duration) || duration < 1 || duration > 10080) {
        await interaction.editReply('Giveaway duration must be between 1 and 10,080 minutes.');
        return;
      }
      if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 20) {
        await interaction.editReply('Winner count must be between 1 and 20.');
        return;
      }
      if (!configuration.channelId) {
        await interaction.editReply('Configure a giveaway channel first with /giveaway config.');
        return;
      }
      const channel = await guild.channels.fetch(configuration.channelId);
      if (!isGiveawayChannel(channel)) {
        await interaction.editReply({
          content: 'The configured giveaway channel is unavailable. Update it with /giveaway config.'
        });
        return;
      }
      if (!await giveawayChannelReady(guild, channel)) {
        await interaction.editReply({
          content: 'SPARTIAN needs View Channel, Send Messages, Embed Links, and Read Message History in the giveaway channel.'
        });
        return;
      }
      const giveawayId = createGiveaway(database, {
        guildId: guild.id,
        channelId: channel.id,
        prize,
        winnerCount,
        endsAtMs: Date.now() + duration * 60_000,
        createdBy: interaction.user.id
      });
      let message: Awaited<ReturnType<GiveawayTextChannel['send']>>;
      try {
        const giveaway = getGiveaway(database, giveawayId)!;
        message = await channel.send({
          embeds: [createGiveawayEmbed(giveaway)],
          components: createGiveawayEntryComponents(giveawayId),
          allowedMentions: { parse: [] }
        });
      } catch (error) {
        cancelGiveawayPosting(database, giveawayId);
        logger.error('Giveaway post could not be created', {
          commandName: interaction.commandName,
          guildId: guild.id,
          giveawayId,
          channelId: channel.id,
          ...errorLogDetails(error, config.token)
        });
        await interaction.editReply('Discord could not post the giveaway. Check SPARTIAN’s permissions in the configured channel; the saved giveaway was cancelled.');
        return;
      }
      let linked = false;
      try {
        linked = attachGiveawayMessage(database, giveawayId, message.id);
      } catch (error) {
        cancelGiveawayPosting(database, giveawayId);
        logger.error('Giveaway post association failed', {
          commandName: interaction.commandName,
          guildId: guild.id,
          giveawayId,
          channelId: channel.id,
          messageId: message.id,
          ...errorLogDetails(error, config.token)
        });
      }
      if (!linked) {
        cancelGiveawayPosting(database, giveawayId);
        logger.error('Giveaway post could not be linked to its persistent record', {
          guildId: guild.id,
          giveawayId,
          channelId: channel.id,
          messageId: message.id
        });
        await interaction.editReply(`Giveaway #${giveawayId} was posted, but its persistent record could not be linked. Please notify a server administrator.`);
        return;
      }
      scheduleGiveawayExpiration(interaction.client, giveawayId);
      await interaction.editReply(`Giveaway **#${giveawayId}** is live in <#${channel.id}> for ${duration} minutes with ${winnerCount} winner${winnerCount === 1 ? '' : 's'}.`);
      return;
    }

    if (subcommand === 'list') {
      const giveaways = listGiveaways(database, guild.id);
      const lines = giveaways.map(giveaway => {
        const ending = giveaway.status === 'active'
          ? `ends <t:${Math.floor(giveaway.ends_at_ms / 1000)}:R>`
          : giveaway.ended_at ? `ended ${giveaway.ended_at}` : giveaway.status;
        const rounds = getGiveawayRoundWinners(database, giveaway.id);
        const latestWinners = rounds[rounds.length - 1]?.winners;
        const winnerText = latestWinners?.length
          ? ` · latest winner${latestWinners.length === 1 ? '' : 's'}: ${latestWinners.map(id => `<@${id}>`).join(', ')}`
          : '';
        return `**#${giveaway.id}** · ${giveaway.status} · ${giveaway.prize} · ${ending}${winnerText}`;
      });
      await interaction.editReply({
        embeds: [new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle('Recent giveaways')
          .setDescription(lines.join('\n').slice(0, 4000) || 'No giveaways have been created yet.')],
        allowedMentions: { parse: [] }
      });
      return;
    }

    const giveawayId = interaction.options.getInteger('id', true);
    const giveaway = getGiveaway(database, giveawayId);
    if (!giveaway || giveaway.guild_id !== guild.id) {
      await interaction.editReply(`Giveaway #${giveawayId} was not found in this server.`);
      return;
    }
    if (subcommand === 'end') {
      const result = finishGiveaway(database, giveaway.id, 'manual');
      if (result.status !== 'ended') {
        await interaction.editReply(`Giveaway #${giveawayId} is no longer active.`);
        return;
      }
      await processGiveawayLifecycle(interaction.client);
      await interaction.editReply({
        content: result.winners?.length
          ? `Giveaway #${giveawayId} ended. Winner${result.winners.length === 1 ? '' : 's'}: ${result.winners.map(id => `<@${id}>`).join(', ')}.`
          : `Giveaway #${giveawayId} ended with no eligible entries.`,
        allowedMentions: { parse: [], users: result.winners ?? [] }
      });
      return;
    }
    if (subcommand === 'reroll') {
      const result = finishGiveaway(database, giveaway.id, 'reroll');
      if (result.status !== 'rerolled') {
        await interaction.editReply(`Giveaway #${giveawayId} must be ended before it can be rerolled.`);
        return;
      }
      await processGiveawayLifecycle(interaction.client);
      await interaction.editReply({
        content: result.winners?.length
          ? `Giveaway #${giveawayId} rerolled. New winner${result.winners.length === 1 ? '' : 's'}: ${result.winners.map(id => `<@${id}>`).join(', ')}.`
          : `Giveaway #${giveawayId} has no eligible entrants to reroll.`,
        allowedMentions: { parse: [], users: result.winners ?? [] }
      });
    }
  }
};
