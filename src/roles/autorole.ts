import { DiscordAPIError, type GuildMember } from 'discord.js';
import type Database from 'better-sqlite3';
import { getAutoRoleConfiguration, getDatabase } from '../database/index.js';
import { logger } from '../logger.js';

export async function handleAutoRoleMember(
  member: GuildMember,
  database?: Database.Database
): Promise<void> {
  if (member.user.bot) return;
  const configuration = getAutoRoleConfiguration(database ?? getDatabase(), member.guild.id);
  if (!configuration.enabled) return;

  for (const roleId of configuration.roleIds) {
    try {
      const role = await member.guild.roles.fetch(roleId);
      if (!role) {
        logger.warn('Configured automatic role no longer exists', {
          guildId: member.guild.id,
          roleId
        });
        continue;
      }
      if (role.id === member.guild.id || role.managed || !role.editable) {
        logger.warn('Automatic role assignment skipped because SPARTIAN cannot assign the role', {
          guildId: member.guild.id,
          roleId
        });
        continue;
      }
      if (member.roles.cache.has(role.id)) continue;
      await member.roles.add(role, 'SPARTIAN automatic role assignment');
      logger.info('Automatic role assigned', {
        guildId: member.guild.id,
        userId: member.user.id,
        roleId
      });
    } catch (error) {
      if (error instanceof DiscordAPIError && error.code === 10011) {
        logger.warn('Configured automatic role no longer exists', {
          guildId: member.guild.id,
          roleId
        });
        continue;
      }
      logger.error('Automatic role assignment failed', {
        guildId: member.guild.id,
        userId: member.user.id,
        roleId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
}
