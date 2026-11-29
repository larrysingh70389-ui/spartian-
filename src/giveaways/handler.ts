import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Client,
  type Guild,
  type Interaction,
  type NewsChannel,
  type TextChannel
} from 'discord.js';
import {
  cancelUnlinkedActiveGiveaways,
  enterGiveaway,
  finishGiveaway,
  getDatabase,
  getGiveaway,
  listActiveGiveaways,
  listDueGiveaways,
  listPendingGiveawayAnnouncements,
  markGiveawayAnnouncement
} from '../database/index.js';
import { logger } from '../logger.js';

const buttonPrefix = 'spartian:giveaway:enter:';
type GiveawayTextChannel = TextChannel | NewsChannel;

export function createGiveawayEmbed(
  giveaway: NonNullable<ReturnType<typeof getGiveaway>>
): EmbedBuilder {
  const active = giveaway.status === 'active';
  return new EmbedBuilder()
    .setColor(active ? 0x5865f2 : 0x747f8d)
    .setTitle(active ? '🎉 Giveaway' : 'Giveaway ended')
    .setDescription(`**Prize:** ${giveaway.prize}`)
    .addFields(
      { name: 'Winners', value: String(giveaway.winner_count), inline: true },
      {
        name: active ? 'Ends' : 'Ended',
        value: active
          ? `<t:${Math.floor(giveaway.ends_at_ms / 1000)}:F> (<t:${Math.floor(giveaway.ends_at_ms / 1000)}:R>)`
          : giveaway.ended_at ?? 'Ended',
        inline: true
      },
      { name: 'Giveaway ID', value: `#${giveaway.id}`, inline: true }
    )
    .setFooter({ text: active ? 'Click the button below to enter. One entry per user.' : 'Entries are closed.' })
    .setTimestamp(new Date(giveaway.created_at));
}

export function createGiveawayEntryComponents(giveawayId: number): ActionRowBuilder<ButtonBuilder>[] {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${buttonPrefix}${giveawayId}`)
      .setLabel('Enter Giveaway')
      .setStyle(ButtonStyle.Success)
  )];
}

export async function handleGiveawayInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() || !interaction.customId.startsWith(buttonPrefix)) return false;
  await handleEntry(interaction);
  return true;
}

async function handleEntry(interaction: ButtonInteraction): Promise<void> {
  const match = /^spartian:giveaway:enter:(\d+)$/.exec(interaction.customId);
  if (!match || !interaction.guildId) {
    await interaction.reply({ content: 'This giveaway button is invalid or unavailable.', ephemeral: true });
    return;
  }
  const result = enterGiveaway(getDatabase(), {
    giveawayId: Number(match[1]),
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    messageId: interaction.message.id,
    userId: interaction.user.id,
    interactionId: interaction.id
  });
  const responses = {
    entered: 'You are entered in this giveaway. Good luck!',
    already_entered: 'You already have an entry in this giveaway.',
    missing: 'This giveaway post is no longer linked to an active record.',
    closed: 'Entries are closed for this giveaway.',
    expired: 'This giveaway has expired. Its results are being processed.'
  };
  await interaction.reply({ content: responses[result], ephemeral: true });
  if (result === 'expired') {
    void processGiveawayLifecycle(interaction.client).catch(error => {
      logger.error('Expired giveaway processing failed after an entry attempt', {
        giveawayId: Number(match[1]),
        interactionId: interaction.id,
        error: error instanceof Error ? error.message : String(error)
      });
    });
  }
}

function isGiveawayChannel(channel: unknown): channel is GiveawayTextChannel {
  return Boolean(channel && typeof channel === 'object'
    && 'type' in channel
    && ((channel as { type: ChannelType }).type === ChannelType.GuildText
      || (channel as { type: ChannelType }).type === ChannelType.GuildAnnouncement));
}

async function finishPost(
  client: Client,
  guildId: string,
  channelId: string,
  messageId: string | null,
  giveaway: NonNullable<ReturnType<typeof getGiveaway>>
): Promise<void> {
  const guild = await client.guilds.fetch(guildId);
  const channel = await guild.channels.fetch(channelId);
  if (!isGiveawayChannel(channel)) throw new Error('Configured giveaway channel is unavailable.');
  if (!messageId) return;
  try {
    const message = await channel.messages.fetch(messageId);
    await message.edit({
      embeds: [createGiveawayEmbed(giveaway)],
      components: [],
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    logger.warn('Giveaway post could not be updated after closing', {
      giveawayId: giveaway.id,
      guildId,
      channelId,
      messageId,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

let lifecyclePromise: Promise<void> | undefined;
let lifecycleRequested = false;
const giveawayTimers = new Map<number, NodeJS.Timeout>();

export function clearGiveawayExpiration(giveawayId: number): void {
  const timer = giveawayTimers.get(giveawayId);
  if (timer) clearTimeout(timer);
  giveawayTimers.delete(giveawayId);
}

export function clearScheduledGiveawayExpirations(): void {
  for (const giveawayId of giveawayTimers.keys()) clearGiveawayExpiration(giveawayId);
}

export function scheduleGiveawayExpiration(client: Client, giveawayId: number): void {
  clearGiveawayExpiration(giveawayId);
  const giveaway = getGiveaway(getDatabase(), giveawayId);
  if (!giveaway || giveaway.status !== 'active' || !giveaway.message_id) return;
  const delay = Math.max(0, giveaway.ends_at_ms - Date.now());
  const timer = setTimeout(() => {
    giveawayTimers.delete(giveawayId);
    void processGiveawayLifecycle(client).catch(error => {
      logger.error('Scheduled giveaway expiry failed', {
        giveawayId,
        error: error instanceof Error ? error.message : String(error)
      });
    });
  }, delay);
  giveawayTimers.set(giveawayId, timer);
}

export function scheduleActiveGiveaways(client: Client): void {
  const cancelled = cancelUnlinkedActiveGiveaways(getDatabase());
  if (cancelled > 0) {
    logger.warn('Cancelled giveaway records interrupted before their posts were linked', { count: cancelled });
  }
  for (const giveaway of listActiveGiveaways(getDatabase())) {
    scheduleGiveawayExpiration(client, giveaway.id);
  }
}

export function processGiveawayLifecycle(client: Client, nowMs = Date.now()): Promise<void> {
  if (lifecyclePromise) {
    lifecycleRequested = true;
    return lifecyclePromise;
  }
  lifecyclePromise = (async () => {
    do {
      lifecycleRequested = false;
      await processGiveawayLifecycleOnce(client, nowMs);
    } while (lifecycleRequested);
  })().finally(() => {
    lifecyclePromise = undefined;
  });
  return lifecyclePromise;
}

async function processGiveawayLifecycleOnce(client: Client, nowMs: number): Promise<void> {
  const database = getDatabase();
  for (const giveaway of listDueGiveaways(database, nowMs)) {
    clearGiveawayExpiration(giveaway.id);
    try {
      finishGiveaway(database, giveaway.id, 'expiry', nowMs);
    } catch (error) {
      logger.error('Expired giveaway transition failed', {
        giveawayId: giveaway.id,
        guildId: giveaway.guild_id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  for (const pending of listPendingGiveawayAnnouncements(database)) {
    try {
      clearGiveawayExpiration(pending.giveaway.id);
      const giveaway = getGiveaway(database, pending.giveaway.id);
      if (!giveaway) continue;
      await finishPost(
        client,
        giveaway.guild_id,
        giveaway.channel_id,
        giveaway.message_id,
        giveaway
      );
      const guild = await client.guilds.fetch(giveaway.guild_id);
      const channel = await guild.channels.fetch(giveaway.channel_id);
      if (!isGiveawayChannel(channel)) throw new Error('Configured giveaway channel is unavailable.');
      const message = pending.winners.length
        ? `🎉 Giveaway **#${giveaway.id}** ended! Winner${pending.winners.length === 1 ? '' : 's'} of **${giveaway.prize}**: ${pending.winners.map(id => `<@${id}>`).join(', ')}`
        : `Giveaway **#${giveaway.id}** ended with no eligible entries. Prize: **${giveaway.prize}**.`;
      const announcement = await channel.send({
        content: message,
        allowedMentions: { parse: [], users: pending.winners },
        nonce: pending.round.id,
        enforceNonce: true
      });
      markGiveawayAnnouncement(database, pending.round.id, announcement.id);
    } catch (error) {
      logger.error('Giveaway result announcement failed; it will be retried', {
        giveawayId: pending.giveaway.id,
        roundId: pending.round.id,
        guildId: pending.giveaway.guild_id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
}

export async function giveawayChannelReady(
  guild: Guild,
  channel: GiveawayTextChannel
): Promise<boolean> {
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  return channel.permissionsFor(botMember)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ReadMessageHistory
  ]) ?? false;
}

export { buttonPrefix as giveawayButtonPrefix };
