import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getTransaction } from "../services/crypto.js";
import type { Command } from "./types.js";

const data = new SlashCommandBuilder().setName("txid").setDescription("Look up a blockchain transaction.")
  .addSubcommand(sub => sub.setName("btc").setDescription("Look up a Bitcoin transaction.")
    .addStringOption(o => o.setName("tx_hash").setDescription("64-character Bitcoin TXID.").setRequired(true).setMaxLength(64)))
  .addSubcommand(sub => sub.setName("eth").setDescription("Look up an Ethereum transaction.")
    .addStringOption(o => o.setName("tx_hash").setDescription("Ethereum transaction hash.").setRequired(true).setMaxLength(66)))
  .addSubcommand(sub => sub.setName("ltc").setDescription("Look up a Litecoin transaction.")
    .addStringOption(o => o.setName("tx_hash").setDescription("64-character Litecoin TXID.").setRequired(true).setMaxLength(64)))
  .addSubcommand(sub => sub.setName("sol").setDescription("Look up a Solana transaction.")
    .addStringOption(o => o.setName("tx_hash").setDescription("Solana transaction signature.").setRequired(true).setMaxLength(100)))
  .addSubcommand(sub => sub.setName("usdt-bep20").setDescription("Look up a BSC transaction, including USDT transfers.")
    .addStringOption(o => o.setName("tx_hash").setDescription("BSC transaction hash.").setRequired(true).setMaxLength(66)));
const command: Command = {
  data,
  async execute(interaction) {
    const network = interaction.options.getSubcommand() as "btc" | "eth" | "ltc" | "sol" | "usdt-bep20";
    const hash = interaction.options.getString("tx_hash", true).trim();
    await interaction.deferReply({ ephemeral: true });
    const result = await getTransaction(network, hash);
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(result.title).setDescription(result.description)
      .addFields({ name: "Transaction", value: `[${hash.slice(0, 12)}…${hash.slice(-8)}](${result.url})` })
      .setFooter({ text: "Blockchain data may be delayed by the explorer or RPC provider." });
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
