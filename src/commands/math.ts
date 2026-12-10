import { SlashCommandBuilder } from "discord.js";
import { evaluateMathExpression } from "../utils/math.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("math")
    .setDescription("Safely evaluate a mathematical expression.")
    .addStringOption((option) => option.setName("expression").setDescription("Example: (12 + 8) * 3 / 2").setRequired(true).setMaxLength(160)),
  async execute(interaction) {
    try {
      const expression = interaction.options.getString("expression", true);
      const result = evaluateMathExpression(expression);
      await interaction.reply({ content: `\`${expression}\` = **${result.toLocaleString("en-US")}**` });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not calculate that expression.", ephemeral: true });
    }
  }
};

export default command;
