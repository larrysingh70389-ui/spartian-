import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("Get information about a Discord user.")
    .addUserOption((option) => option.setName("user").setDescription("The user to inspect.").setRequired(false)),
  async execute(interaction) {
    const target = interaction.options.getUser("user") ?? interaction.user;
    const user = await interaction.client.users.fetch(target.id, { force: true });
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(user.globalName ?? user.username)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: "Username", value: user.tag, inline: true },
        { name: "User ID", value: user.id, inline: true },
        { name: "Bot account", value: user.bot ? "Yes" : "No", inline: true },
        { name: "Account created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:F>`, inline: false }
      );
    const banner = user.bannerURL({ size: 1024 });
    if (banner) embed.setImage(banner);
    await interaction.reply({ embeds: [embed] });
  }
};

export default command;
