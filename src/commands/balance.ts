import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { getAddressBalance, validateAddress } from "../services/crypto.js";
import type { Command } from "./types.js";

const data = new SlashCommandBuilder().setName("balance").setDescription("Check a public crypto address balance.")
  .addSubcommand(sub => sub.setName("eth").setDescription("Check an Ethereum native balance.")
    .addStringOption(o => o.setName("address").setDescription("Ethereum public address.").setRequired(true).setMaxLength(42)))
  .addSubcommand(sub => sub.setName("ltc").setDescription("Check a Litecoin balance.")
    .addStringOption(o => o.setName("address").setDescription("Litecoin public address.").setRequired(true).setMaxLength(120)))
  .addSubcommand(sub => sub.setName("sol").setDescription("Check a Solana balance.")
    .addStringOption(o => o.setName("address").setDescription("Solana public address.").setRequired(true).setMaxLength(44)))
  .addSubcommand(sub => sub.setName("usdt-bep20").setDescription("Check USDT BEP-20 token balance on BNB Smart Chain.")
    .addStringOption(o => o.setName("address").setDescription("BNB Smart Chain public address.").setRequired(true).setMaxLength(42)));

const command: Command = {
  data,
  async execute(interaction) {
    const network = interaction.options.getSubcommand() as "eth" | "ltc" | "sol" | "usdt-bep20";
    const address = interaction.options.getString("address", true).trim();
    const validNetwork = network === "usdt-bep20" ? "bnb" : network;
    if (!validateAddress(validNetwork, address)) {
      await interaction.reply({ content: "That address doesn't match the expected format for this network.", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const result = await getAddressBalance(network, address);
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${result.symbol} balance`)
      .setDescription(`**${result.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${result.symbol}**`)
      .addFields({ name: "Address", value: `\`${address}\`` });
    await interaction.editReply({ embeds: [embed] });
  }
};
export default command;
