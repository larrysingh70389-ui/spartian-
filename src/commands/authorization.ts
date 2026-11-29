import type { ChatInputCommandInteraction } from 'discord.js';
import { config } from '../config.js';
import { logger } from '../logger.js';

export async function requireOwner(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (config.ownerIds.includes(interaction.user.id)) return true;

  logger.warn('Unauthorized owner-only command attempt', {
    command: interaction.commandName,
    userId: interaction.user.id,
    guildId: interaction.guildId
  });
  await interaction.reply({
    content: 'You are not authorized to use this command.',
    ephemeral: true
  });
  return false;
}
