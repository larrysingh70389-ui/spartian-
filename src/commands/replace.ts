import { SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("replace").setDescription("Replace text inside a message.")
    .addStringOption(o => o.setName("text").setDescription("Original text.").setRequired(true).setMaxLength(1800))
    .addStringOption(o => o.setName("find").setDescription("Text to find.").setRequired(true).setMaxLength(200))
    .addStringOption(o => o.setName("with").setDescription("Replacement text.").setRequired(true).setMaxLength(200)),
  async execute(interaction) {
    const source = interaction.options.getString("text", true);
    const find = interaction.options.getString("find", true);
    const replacement = interaction.options.getString("with", true);
    if (!find) {
      await interaction.reply({ content: "The find text cannot be empty.", ephemeral: true });
      return;
    }
    const result = source.split(find).join(replacement);
    if (result.length > 1900) {
      await interaction.reply({ content: "The result is too long to send.", ephemeral: true });
      return;
    }
    await interaction.reply({ content: result || "(empty result)", allowedMentions: { parse: [] } });
  }
};
export default command;
