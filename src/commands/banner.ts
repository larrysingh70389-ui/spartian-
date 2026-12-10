import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("banner")
    .setDescription("Fetch a user's profile banner.")
    .addUserOption((option) => option.setName("user").setDescription("The user whose banner you want.").setRequired(false)),
  async execute(interaction) {
    const target = interaction.options.getUser("user") ?? interaction.user;
    const user = await interaction.client.users.fetch(target.id, { force: true });
    const banner = user.bannerURL({ size: 4096 });
    if (!banner) {
      await interaction.reply({ content: `${user.username} doesn't have a profile banner.`, ephemeral: true });
      return;
    }
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${user.username}'s banner`).setImage(banner).setURL(banner);
    await interaction.reply({ embeds: [embed] });
  }
};

export default command;
