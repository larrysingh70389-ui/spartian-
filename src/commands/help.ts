import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show available Spartian commands."),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("SPARTIAN — Help")
      .setDescription("Your modular all-in-one Discord bot.")
      .addFields(
        { name: "General", value: "`/help` — Show this help menu.\n`/ping` — Check bot latency." },
        { name: "Owner", value: "`/say` — Send a message as the bot (authorized owners only)." }
      )
      .setFooter({ text: "More modules will be added in stages." });
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};

export default command;
