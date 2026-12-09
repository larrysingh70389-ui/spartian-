import { SlashCommandBuilder } from 'discord.js';
import { enforceCommandCooldown } from './cooldowns.js';
import type { SpartianCommand } from './types.js';

export const pingCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check Spartian response and Discord latency.'),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'ping', 5_000)) return;
    const startedAt = Date.now();
    await interaction.reply({ content: 'Checking Discord connection…', ephemeral: true });
    const responseLatency = Date.now() - startedAt;
    const gatewayLatency = interaction.client.ws.ping;
    await interaction.editReply(
      `**SPARTIAN • Pong!**\nGateway latency: **${gatewayLatency} ms**\nAPI response: **${responseLatency} ms**`
    );
  }
};
