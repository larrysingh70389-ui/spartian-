import { SlashCommandBuilder } from "discord.js";
import { decryptText } from "../utils/security.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("decrypt").setDescription("Decrypt text encrypted by Spartian.")
    .addStringOption(o => o.setName("data").setDescription("Encrypted data string.").setRequired(true).setMaxLength(12000))
    .addStringOption(o => o.setName("password").setDescription("The original password.").setRequired(true).setMinLength(8).setMaxLength(256)),
  async execute(interaction) {
    try {
      const result = decryptText(interaction.options.getString("data", true), interaction.options.getString("password", true));
      await interaction.reply({ content: result.length > 1900 ? "Decrypted text is too long to display safely in Discord." : result, ephemeral: true });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Decryption failed.", ephemeral: true });
    }
  }
};
export default command;
