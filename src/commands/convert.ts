import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { convertCurrency } from "../services/crypto.js";
import type { Command } from "./types.js";

const data = new SlashCommandBuilder().setName("convert").setDescription("Convert between supported cryptocurrencies and fiat currencies.")
  .addNumberOption(o => o.setName("amount").setDescription("Amount to convert.").setRequired(true).setMinValue(0.00000001).setMaxValue(1_000_000_000_000))
  .addStringOption(o => o.setName("from").setDescription("Source currency, e.g. BTC, ETH, USD, INR.").setRequired(true).setMaxLength(12))
  .addStringOption(o => o.setName("to").setDescription("Target currency, e.g. BTC, ETH, USD, INR.").setRequired(true).setMaxLength(12));
const command: Command = {
  data,
  async execute(interaction) {
    const amount = interaction.options.getNumber("amount", true);
    const from = interaction.options.getString("from", true);
    const to = interaction.options.getString("to", true);
    await interaction.deferReply({ ephemeral: true });
    const result = await convertCurrency(amount, from, to);
    const formatted = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 12 }).format(result);
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("Currency conversion")
      .setDescription(`**${amount} ${from.toUpperCase()} = ${formatted} ${to.toUpperCase()}**`)
      .setFooter({ text: "Indicative rates only; exchange fees and spreads are not included." });
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
