import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { isOwner } from "../config.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("say")
    .setDescription("Send a message as Spartian (bot owners only).")
    .addStringOption((option) =>
      option.setName("message").setDescription("The exact message to send.").setRequired(true).setMaxLength(2000)
    ),
  async execute(interaction) {
    if (!isOwner(interaction.user.id)) {
      await interaction.reply({ content: "You are not authorized to use this command.", flags: MessageFlags.Ephemeral });
      return;
    }

    const message = interaction.options.getString("message", true);
    await interaction.reply({
      content: message,
      allowedMentions: { parse: [], users: [], roles: [], repliedUser: false }
    });
  }
};

export default command;
