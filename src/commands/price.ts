import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getCoinPrice } from "../services/crypto.js";
import type { Command } from "./types.js";

const data = new SlashCommandBuilder().setName("price").setDescription("Get the current price of a cryptocurrency.")
  .addStringOption(o => o.setName("coin").setDescription("Coin symbol or supported name, e.g. BTC, ETH, SOL.").setRequired(true).setMaxLength(30))
  .addStringOption(o => o.setName("currency").setDescription("Quote currency (default USD).").setMaxLength(5));
const command: Command = {
  data,
  async execute(interaction) {
    const coin = interaction.options.getString("coin", true);
    const currency = interaction.options.getString("currency") ?? "usd";
    await interaction.deferReply({ ephemeral: true });
    const result = await getCoinPrice(coin, currency);
    const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: result.currency, maximumFractionDigits: 8 }).format(result.price);
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${coin.toUpperCase()} price`).setDescription(`**${formatted}**`)
      .setFooter({ text: "Market data by CoinGecko. Prices can change rapidly." });
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
