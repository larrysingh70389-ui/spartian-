import { SlashCommandBuilder } from "discord.js";
import { encryptText } from "../utils/security.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("encrypt").setDescription("Encrypt text with a password using AES-256-GCM.")
    .addStringOption(o => o.setName("text").setDescription("Text to encrypt (up to 4,000 characters).").setRequired(true).setMaxLength(4000))
    .addStringOption(o => o.setName("password").setDescription("Password (8–256 characters).").setRequired(true).setMinLength(8).setMaxLength(256)),
  async execute(interaction) {
    try {
      const result = encryptText(interaction.options.getString("text", true), interaction.options.getString("password", true));
      if (result.length > 1900) {
        await interaction.reply({ content: "Encrypted output is too large for Discord. Use shorter text.", ephemeral: true });
        return;
      }
      await interaction.reply({ content: `Encrypted data (save this string):\n\`\`\`\n${result}\n\`\`\`\nKeep your password separately; Spartian does not store it.`, ephemeral: true });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Encryption failed.", ephemeral: true });
    }
  }
};
export default command;
