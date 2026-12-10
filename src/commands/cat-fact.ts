import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("cat-fact").setDescription("Get a random fact about cats."),
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch("https://catfact.ninja/fact", { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Cat-fact provider is unavailable.");
    const payload = await response.json() as { fact?: unknown };
    if (typeof payload.fact !== "string" || !payload.fact.trim()) throw new Error("The cat-fact provider returned an invalid response.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xe67e22).setTitle("🐈 Cat fact").setDescription(payload.fact.slice(0, 4000))] });
  }
};
export default command;
