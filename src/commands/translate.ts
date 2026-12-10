import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("translate").setDescription("Translate text using MyMemory.")
    .addStringOption(o => o.setName("text").setDescription("Text to translate.").setRequired(true).setMaxLength(450))
    .addStringOption(o => o.setName("from").setDescription("Source language code, e.g. en.").setRequired(true).setMinLength(2).setMaxLength(5))
    .addStringOption(o => o.setName("to").setDescription("Target language code, e.g. hi.").setRequired(true).setMinLength(2).setMaxLength(5)),
  async execute(interaction) {
    const text = interaction.options.getString("text", true).trim();
    const from = interaction.options.getString("from", true).toLowerCase();
    const to = interaction.options.getString("to", true).toLowerCase();
    if (!/^[a-z]{2,5}$/.test(from) || !/^[a-z]{2,5}$/.test(to)) {
      await interaction.reply({ content: "Use language codes containing 2–5 letters, such as en, hi, mr or es.", ephemeral: true });
      return;
    }
    await interaction.deferReply();
    const endpoint = new URL("https://api.mymemory.translated.net/get");
    endpoint.searchParams.set("q", text);
    endpoint.searchParams.set("langpair", `${from}|${to}`);
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Translation provider is unavailable.");
    const payload = await response.json() as { responseStatus?: number; responseData?: { translatedText?: unknown } };
    const translated = payload.responseData?.translatedText;
    if (payload.responseStatus !== 200 || typeof translated !== "string" || !translated.trim()) throw new Error("The provider could not translate that text. Check the language codes and try again.");
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x3498db).setTitle(`Translation: ${from} → ${to}`).setDescription(translated.slice(0, 4000)).setFooter({ text: "Translation provided by MyMemory; review important translations." })] });
  }
};
export default command;
