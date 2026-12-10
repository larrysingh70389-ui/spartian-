import { SlashCommandBuilder } from "discord.js";
import { sanitizeUrl } from "../utils/text.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("sanitize-url")
    .setDescription("Remove common tracking parameters from a URL.")
    .addStringOption((option) => option.setName("url").setDescription("The URL to clean.").setRequired(true).setMaxLength(2000)),
  async execute(interaction) {
    try {
      const cleaned = sanitizeUrl(interaction.options.getString("url", true));
      await interaction.reply({ content: cleaned });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not clean that URL.", ephemeral: true });
    }
  }
};

export default command;
