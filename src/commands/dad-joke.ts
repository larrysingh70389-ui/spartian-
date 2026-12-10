import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("dad-joke").setDescription("Get a random dad joke."),
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch("https://icanhazdadjoke.com/", {
      headers: { Accept: "application/json", "User-Agent": "Spartian Discord Bot (https://github.com/larrysingh70389-ui/spartian-)" },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("Dad-joke provider is unavailable.");
    const payload = await response.json() as { joke?: unknown };
    if (typeof payload.joke !== "string" || !payload.joke.trim()) throw new Error("The joke provider returned an invalid response.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle("Dad joke").setDescription(payload.joke.slice(0, 4000))] });
  }
};
export default command;
