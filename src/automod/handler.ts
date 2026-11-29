import { DiscordAPIError, EmbedBuilder, type Message } from 'discord.js';
import type Database from 'better-sqlite3';
import {
  getAutoModSettings,
  getDatabase,
  getLoggingConfiguration,
  hasAutoModAction,
  listAutoModExemptions,
  recordAutoModAction
} from '../database/index.js';
import { logger } from '../logger.js';
import { logModerationCase } from '../logging/handler.js';
import { AutoModActionGuard, countMessageMentions, detectContentRule, messageIsExempt, SpamTracker } from './detector.js';

const spamTracker = new SpamTracker();
const actionGuard = new AutoModActionGuard();

export interface AutoModHandlerDependencies {
  database?: Database.Database;
  spamTracker?: SpamTracker;
  actionGuard?: AutoModActionGuard;
  now?: () => number;
}

function isAlreadyDeleted(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === 10008;
}

async function notifyLogChannel(
  message: Message,
  logChannelId: string,
  rule: string,
  punishment: string,
  caseId: number
): Promise<void> {
  try {
    const channel = await message.guild!.channels.fetch(logChannelId);
    if (!channel || !channel.isTextBased() || !('send' in channel)) {
      logger.warn('AutoMod log channel is unavailable or cannot receive messages', {
        guildId: message.guildId,
        channelId: logChannelId
      });
      return;
    }

    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0xed4245)
          .setTitle('SPARTIAN AutoMod action')
          .addFields(
            { name: 'Rule', value: rule, inline: true },
            { name: 'Action', value: punishment, inline: true },
            { name: 'Member ID', value: message.author.id, inline: true },
            { name: 'Channel ID', value: message.channelId, inline: true },
            { name: 'Case', value: `#${caseId}`, inline: true }
          )
          .setTimestamp()
      ],
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    logger.warn('AutoMod log-channel notification failed', {
      guildId: message.guildId,
      channelId: logChannelId,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

export async function handleAutoModMessage(
  message: Message,
  dependencies: AutoModHandlerDependencies = {}
): Promise<void> {
  const guild = message.guild;
  if (!guild || message.author.bot || message.webhookId) return;

  const database = dependencies.database ?? getDatabase();
  const settings = getAutoModSettings(database, guild.id);
  if (!settings.enabled) return;
  if (!settings.spamEnabled && !settings.linksEnabled && !settings.wordsEnabled
    && !settings.capsEnabled && !settings.mentionsEnabled) return;

  const exemptions = listAutoModExemptions(database, guild.id);
  const roleIds = message.member?.roles.cache.map(role => role.id) ?? [];
  if (messageIsExempt(message.channelId, roleIds, exemptions)) return;

  const now = (dependencies.now ?? Date.now)();
  const currentSpamTracker = dependencies.spamTracker ?? spamTracker;
  const spamDetected = settings.spamEnabled && currentSpamTracker.record(
    guild.id,
    message.author.id,
    now,
    settings.spamThreshold,
    settings.spamWindowSeconds
  );
  const mentionCount = countMessageMentions(message.content);
  const rule = spamDetected
    ? 'spam'
    : detectContentRule(message.content, mentionCount, settings);
  if (!rule) return;
  if (hasAutoModAction(database, guild.id, message.id, rule)) return;

  const currentActionGuard = dependencies.actionGuard ?? actionGuard;
  if (!currentActionGuard.claim(guild.id, message.author.id, message.id, now)) return;

  try {
    const reason = `SPARTIAN AutoMod: ${rule} rule`;
    if (settings.punishment === 'delete') {
      try {
        await message.delete();
      } catch (error) {
        if (isAlreadyDeleted(error)) {
          logger.debug('AutoMod skipped a message that was already deleted', {
            guildId: guild.id,
            messageId: message.id
          });
          return;
        }
        throw error;
      }
    } else if (settings.punishment === 'timeout') {
      if (!message.member?.moderatable) {
        logger.warn('AutoMod timeout skipped because the member is not moderatable', {
          guildId: guild.id,
          userId: message.author.id
        });
        return;
      }
      await message.member.timeout(settings.timeoutSeconds * 1000, reason);
    }

    const moderatorUserId = message.client.user?.id;
    if (!moderatorUserId) throw new Error('SPARTIAN user identity is unavailable while processing AutoMod.');
    const caseId = recordAutoModAction(database, {
      guildId: guild.id,
      channelId: message.channelId,
      userId: message.author.id,
      messageId: message.id,
      rule,
      punishment: settings.punishment,
      details: `${rule} rule triggered`,
      moderatorUserId,
      reason
    });
    if (!caseId) {
      logger.warn('AutoMod action was already recorded; duplicate action skipped', {
        guildId: guild.id,
        messageId: message.id,
        rule
      });
      return;
    }
    const serverLogging = getLoggingConfiguration(database, guild.id);
    if (settings.logChannelId !== serverLogging.channelId) {
      await logModerationCase(guild, {
        action: `automod_${rule}`,
        targetId: message.author.id,
        moderatorId: moderatorUserId,
        caseId
      }, { database });
    }

    logger.info('AutoMod action applied', {
      guildId: guild.id,
      userId: message.author.id,
      channelId: message.channelId,
      rule,
      punishment: settings.punishment,
      caseId
    });

    if (settings.punishment === 'warn') {
      try {
        await message.author.send(`A message you sent in server ${guild.id} triggered SPARTIAN AutoMod (${rule}). Case #${caseId}.`);
      } catch (error) {
        logger.warn('AutoMod warning was saved, but its direct-message notification failed', {
          guildId: guild.id,
          userId: message.author.id,
          caseId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
    if (settings.logChannelId) {
      await notifyLogChannel(message, settings.logChannelId, rule, settings.punishment, caseId);
    }
  } finally {
    currentActionGuard.release(guild.id, message.id);
  }
}
