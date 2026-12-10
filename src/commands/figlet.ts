import { SlashCommandBuilder } from "discord.js";
import { renderFiglet } from "../utils/figlet.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("figlet").setDescription("Render text as large ASCII art.")
    .addStringOption(o => o.setName("text").setDescription("Text (up to 18 characters).").setRequired(true).setMaxLength(18)),
  async execute(interaction) {
    try {
      const art = renderFiglet(interaction.options.getString("text", true));
      await interaction.reply({ content: `\`\`\n${art}\n\`\`\`\n`, ephemeral: true });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not render that text.", ephemeral: true });
    }
  }
};
export default command;
