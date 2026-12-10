import { SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check Spartian's response time."),
  async execute(interaction) {
    const sent = await interaction.reply({ content: "Pinging…", fetchReply: true });
    const roundTrip = sent.createdTimestamp - interaction.createdTimestamp;
    await interaction.editReply(`Pong! API: ${Math.round(interaction.client.ws.ping)}ms · Round trip: ${roundTrip}ms`);
  }
};

export default command;
