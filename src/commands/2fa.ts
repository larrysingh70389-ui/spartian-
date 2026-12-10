import { SlashCommandBuilder } from "discord.js";
import { generateTotp } from "../utils/security.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("2fa").setDescription("Generate a current 6-digit TOTP code from a Base32 secret.")
    .addStringOption(o => o.setName("secret").setDescription("Base32 authenticator secret. Never share it with anyone.").setRequired(true).setMinLength(16).setMaxLength(128)),
  async execute(interaction) {
    try {
      const code = generateTotp(interaction.options.getString("secret", true));
      const seconds = 30 - Math.floor((Date.now() % 30_000) / 1000);
      await interaction.reply({ content: `Your current 2FA code: **${code}**\nExpires in about ${seconds} seconds. This is ephemeral; the secret is not stored or logged.`, ephemeral: true });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not generate a 2FA code.", ephemeral: true });
    }
  }
};
export default command;
