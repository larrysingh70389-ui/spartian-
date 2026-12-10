import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("tinyurl").setDescription("Shorten a URL.")
    .addStringOption(o => o.setName("url").setDescription("HTTPS URL to shorten.").setRequired(true).setMaxLength(1800)),
  async execute(interaction) {
    let input: URL;
    try { input = new URL(interaction.options.getString("url", true)); }
    catch { await interaction.reply({ content: "Enter a valid URL.", ephemeral: true }); return; }
    if (input.protocol !== "https:" || input.username || input.password) {
      await interaction.reply({ content: "Only public HTTPS URLs are supported.", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const endpoint = new URL("https://is.gd/create.php");
    endpoint.searchParams.set("format", "simple");
    endpoint.searchParams.set("url", input.toString());
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
    const short = (await response.text()).trim();
    if (!response.ok || !/^https:\/\/is\.gd\/[A-Za-z0-9]+$/.test(short)) throw new Error("URL shortener is unavailable or rejected this URL.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x2ecc71).setTitle("Shortened URL").setDescription(`[${short}](<${short}>)`).setFooter({ text: "The URL was sent to is.gd to create this short link." })] });
  }
};
export default command;
