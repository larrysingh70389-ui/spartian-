import { SlashCommandBuilder } from "discord.js";
import { convertBinary } from "../utils/text.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("binary")
    .setDescription("Convert text to binary or binary to text.")
    .addStringOption((option) => option.setName("input").setDescription("Text or 8-bit binary groups.").setRequired(true).setMaxLength(1500)),
  async execute(interaction) {
    try {
      const output = convertBinary(interaction.options.getString("input", true));
      if (output.length > 1900) {
        await interaction.reply({ content: "The converted result is too long to display.", ephemeral: true });
        return;
      }
      await interaction.reply({ content: `\`\`\`\n${output}\n\`\`\`` });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not convert that input.", ephemeral: true });
    }
  }
};

export default command;
