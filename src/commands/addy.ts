import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { database } from "../database/index.js";
import { NETWORKS, validateAddress, type Network } from "../services/crypto.js";
import type { Command } from "./types.js";

const choices = NETWORKS.map(([value, name]) => ({ name, value }));
const data = new SlashCommandBuilder().setName("addy").setDescription("Manage your saved public crypto addresses.")
  .addSubcommand(sub => sub.setName("set").setDescription("Save a public wallet address.")
    .addStringOption(o => o.setName("network").setDescription("Blockchain or token network.").setRequired(true).addChoices(...choices))
    .addStringOption(o => o.setName("address").setDescription("Public receiving address only. Never enter a seed phrase or private key.").setRequired(true).setMaxLength(120)))
  .addSubcommand(sub => sub.setName("get").setDescription("Show one of your saved public addresses.")
    .addStringOption(o => o.setName("network").setDescription("Network to show.").setRequired(true).addChoices(...choices)));

const upsert = database.prepare("INSERT INTO crypto_addresses (user_id, network, address, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, network) DO UPDATE SET address = excluded.address, updated_at = excluded.updated_at");
const find = database.prepare("SELECT address FROM crypto_addresses WHERE user_id = ? AND network = ?");
const command: Command = {
  data,
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const network = interaction.options.getString("network", true) as Network;
    if (action === "set") {
      const address = interaction.options.getString("address", true).trim();
      if (!validateAddress(network, address)) {
        await interaction.reply({ content: "That address doesn't match the expected format for this network. Check the network and address, then try again.", ephemeral: true });
        return;
      }
      upsert.run(interaction.user.id, network, address, Date.now());
      await interaction.reply({ content: "Saved your public " + network.toUpperCase() + " address. Only you can retrieve it with /addy get.", ephemeral: true });
      return;
    }
    const saved = find.get(interaction.user.id, network) as { address: string } | undefined;
    if (!saved) {
      await interaction.reply({ content: "You haven't saved a " + network.toUpperCase() + " address yet. Use /addy set first.", ephemeral: true });
      return;
    }
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("Your " + network.toUpperCase() + " public address")
      .setDescription("Public address: " + saved.address).setFooter({ text: "Visible only to you. Public addresses are not private keys." });
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
export default command;
