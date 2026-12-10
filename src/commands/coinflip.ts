import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { randomInt } from "node:crypto";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("coinflip").setDescription("Flip a coin."),
  async execute(interaction) {
    const result = randomInt(2) === 0 ? "Heads" : "Tails";
    const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle("🪙 Coin flip").setDescription(`**${result}!**`);
    await interaction.reply({ embeds: [embed] });
  }
};
export default command;
