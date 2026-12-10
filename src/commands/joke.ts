import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("joke").setDescription("Get a random clean joke."),
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch("https://official-joke-api.appspot.com/random_joke", { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Joke provider is unavailable.");
    const payload = await response.json() as { setup?: unknown; punchline?: unknown };
    if (typeof payload.setup !== "string" || typeof payload.punchline !== "string") throw new Error("The joke provider returned an invalid response.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle("Random joke").setDescription(`${payload.setup}\n\n**${payload.punchline}**`.slice(0, 4000))] });
  }
};
export default command;
