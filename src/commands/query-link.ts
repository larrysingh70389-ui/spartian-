import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const engines = ["google", "youtube", "bing", "duckduckgo"] as const;
const command: Command = {
  data: new SlashCommandBuilder().setName("query-link").setDescription("Create a search link.")
    .addStringOption(o => o.setName("query").setDescription("What to search for.").setRequired(true).setMaxLength(300))
    .addStringOption(o => o.setName("engine").setDescription("Search provider.").addChoices(
      { name: "Google", value: "google" }, { name: "YouTube", value: "youtube" },
      { name: "Bing", value: "bing" }, { name: "DuckDuckGo", value: "duckduckgo" }
    )),
  async execute(interaction) {
    const query = interaction.options.getString("query", true).trim();
    const engine = (interaction.options.getString("engine") ?? "google") as typeof engines[number];
    const bases: Record<typeof engines[number], string> = {
      google: "https://www.google.com/search?q=", youtube: "https://www.youtube.com/results?search_query=",
      bing: "https://www.bing.com/search?q=", duckduckgo: "https://duckduckgo.com/?q="
    };
    const url = bases[engine] + encodeURIComponent(query);
    await interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle("Search link").setDescription(`[${query.replace(/[\[\]]/g, "")}](<${url}>)`)] , ephemeral: true });
  }
};
export default command;
