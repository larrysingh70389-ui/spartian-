import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder()
    .setName("dictionary")
    .setDescription("Look up an English word.")
    .addStringOption(option => option.setName("word").setDescription("Word to define.").setRequired(true).setMaxLength(80)),
  async execute(interaction) {
    const word = interaction.options.getString("word", true).trim();
    if (!/^[A-Za-z' -]+$/.test(word)) {
      await interaction.reply({ content: "Enter a word using English letters, spaces, apostrophes or hyphens.", ephemeral: true });
      return;
    }
    await interaction.deferReply();
    const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(8000) });
    if (response.status === 404) {
      await interaction.editReply(`I couldn't find **${word.slice(0, 80)}** in the dictionary.`);
      return;
    }
    if (!response.ok) throw new Error("Dictionary provider is unavailable.");
    const payload = await response.json() as Array<{ word?: unknown; phonetic?: unknown; meanings?: Array<{ partOfSpeech?: unknown; definitions?: Array<{ definition?: unknown; example?: unknown }> }> }>;
    const entry = payload[0];
    if (!entry || !Array.isArray(entry.meanings)) throw new Error("The dictionary returned an invalid response.");
    const fields = entry.meanings.slice(0, 5).map(meaning => {
      const definition = meaning.definitions?.[0];
      const body = typeof definition?.definition === "string" ? definition.definition : "No definition provided.";
      const example = typeof definition?.example === "string" ? `\n_Example: ${definition.example.slice(0, 250)}_` : "";
      return { name: typeof meaning.partOfSpeech === "string" ? meaning.partOfSpeech : "Meaning", value: (body + example).slice(0, 1000) };
    });
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(String(entry.word ?? word).slice(0, 256)).addFields(fields);
    if (typeof entry.phonetic === "string") embed.setDescription(entry.phonetic.slice(0, 500));
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
