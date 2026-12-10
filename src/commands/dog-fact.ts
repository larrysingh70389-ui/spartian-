import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("dog-fact").setDescription("Get a random fact about dogs."),
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch("https://dogapi.dog/api/v2/facts", { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Dog-fact provider is unavailable.");
    const payload = await response.json() as { data?: Array<{ attributes?: { body?: unknown } }> };
    const fact = payload.data?.[0]?.attributes?.body;
    if (typeof fact !== "string" || !fact.trim()) throw new Error("The dog-fact provider returned an invalid response.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x9b7653).setTitle("🐕 Dog fact").setDescription(fact.slice(0, 4000))] });
  }
};
export default command;
