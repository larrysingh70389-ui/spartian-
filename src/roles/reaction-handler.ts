import {
  DiscordAPIError,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User
} from 'discord.js';
import type Database from 'better-sqlite3';
import {
  getDatabase,
  getReactionRole,
  removeReactionRolesForMessages
} from '../database/index.js';
import { logger } from '../logger.js';

function emojiKey(reaction: MessageReaction | PartialMessageReaction): string | undefined {
  if (reaction.emoji.id) return `custom:${reaction.emoji.id}`;
  if (reaction.emoji.name) return `unicode:${reaction.emoji.name}`;
  return undefined;
}

function isUnavailableDiscordEntity(error: unknown): boolean {
  return error instanceof DiscordAPIError && [10003, 10007, 10008, 10011, 10014].includes(Number(error.code));
}

async function handleReactionRole(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  operation: 'add' | 'remove',
  database?: Database.Database
): Promise<void> {
  if (user.bot) return;

  try {
    if (reaction.partial) await reaction.fetch();
    if (reaction.message.partial) await reaction.message.fetch();
  } catch (error) {
    if (isUnavailableDiscordEntity(error)) {
      if (error instanceof DiscordAPIError && [10003, 10008].includes(Number(error.code))) {
        const guild = reaction.message.guild;
        if (guild) {
          removeReactionRolesForMessages(
            database ?? getDatabase(),
            guild.id,
            [reaction.message.id]
          );
        }
      }
      logger.debug('Reaction-role event refers to an unavailable message or reaction', {
        messageId: reaction.message.id,
        operation
      });
      return;
    }
    throw error;
  }

  const message = reaction.message;
  const guild = message.guild;
  const key = emojiKey(reaction);
  if (!guild || !key) return;

  const mapping = getReactionRole(database ?? getDatabase(), guild.id, message.id, key);
  if (!mapping) return;

  let member;
  try {
    member = await guild.members.fetch(user.id);
  } catch (error) {
    if (isUnavailableDiscordEntity(error)) {
      logger.debug('Reaction-role member is no longer in the server', {
        guildId: guild.id,
        userId: user.id,
        messageId: message.id
      });
      return;
    }
    throw error;
  }

  let role;
  try {
    role = await guild.roles.fetch(mapping.role_id);
  } catch (error) {
    if (isUnavailableDiscordEntity(error)) {
      logger.warn('Reaction-role mapping references an unavailable role', {
        guildId: guild.id,
        messageId: message.id,
        roleId: mapping.role_id
      });
      return;
    }
    throw error;
  }
  if (!role) {
    logger.warn('Reaction-role mapping references an unavailable role', {
      guildId: guild.id,
      messageId: message.id,
      roleId: mapping.role_id
    });
    return;
  }

  if (role.id === guild.id || role.managed || !role.editable) {
    logger.warn('Reaction-role action skipped because SPARTIAN cannot manage the role', {
      guildId: guild.id,
      messageId: message.id,
      roleId: role.id
    });
    return;
  }

  if (operation === 'add' && !member.roles.cache.has(role.id)) {
    await member.roles.add(role, 'SPARTIAN reaction role');
  } else if (operation === 'remove' && member.roles.cache.has(role.id)) {
    await member.roles.remove(role, 'SPARTIAN reaction role removed');
  } else {
    return;
  }
  logger.info('Reaction role updated', {
    guildId: guild.id,
    userId: user.id,
    roleId: role.id,
    operation,
    messageId: message.id
  });
}

export function handleReactionRoleAdd(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  database?: Database.Database
): Promise<void> {
  return handleReactionRole(reaction, user, 'add', database);
}

export function handleReactionRoleRemove(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  database?: Database.Database
): Promise<void> {
  return handleReactionRole(reaction, user, 'remove', database);
}
