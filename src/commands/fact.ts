import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("fact").setDescription("Get a random interesting fact."),
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en", { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Fact provider is unavailable.");
    const payload = await response.json() as { text?: unknown };
    if (typeof payload.text !== "string" || !payload.text.trim()) throw new Error("The fact provider returned an invalid response.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x2ecc71).setTitle("Did you know?").setDescription(payload.text.slice(0, 4000))] });
  }
};
export default command;
