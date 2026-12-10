import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("avatar")
    .setDescription("Fetch a user's avatar.")
    .addUserOption((option) => option.setName("user").setDescription("The user whose avatar you want.").setRequired(false)),
  async execute(interaction) {
    const target = interaction.options.getUser("user") ?? interaction.user;
    const image = target.displayAvatarURL({ size: 4096, extension: "png" });
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${target.username}'s avatar`).setImage(image).setURL(image);
    await interaction.reply({ embeds: [embed] });
  }
};

export default command;
