import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("wikipedia").setDescription("Search Wikipedia for an article.")
    .addStringOption(o => o.setName("query").setDescription("Article or topic.").setRequired(true).setMaxLength(150)),
  async execute(interaction) {
    const query = interaction.options.getString("query", true).trim();
    await interaction.deferReply();
    const search = new URL("https://en.wikipedia.org/w/api.php");
    search.search = new URLSearchParams({ action: "query", list: "search", srsearch: query, srlimit: "1", format: "json", origin: "*" }).toString();
    const response = await fetch(search, { headers: { "User-Agent": "SpartianDiscordBot/1.0" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Wikipedia is unavailable.");
    const data = await response.json() as { query?: { search?: Array<{ title?: string; snippet?: string }> } };
    const result = data.query?.search?.[0];
    if (!result?.title) { await interaction.editReply(`No Wikipedia article found for **${query}**.`); return; }
    const page = new URL("https://en.wikipedia.org/wiki/" + encodeURIComponent(result.title.replace(/ /g, "_")));
    const embed = new EmbedBuilder().setColor(0x777777).setTitle(result.title.slice(0, 256))
      .setURL(page.toString()).setDescription((result.snippet ?? "Open the article to read more.").replace(/<[^>]*>/g, "").slice(0, 3500));
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
