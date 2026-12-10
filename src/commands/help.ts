import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("help").setDescription("Show available Spartian commands."),
  async execute(interaction) {
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("SPARTIAN — Help")
      .setDescription("Utility, fun and tool commands currently available.")
      .addFields(
        { name: "General", value: "`/help` — Show this help menu.\n`/ping` — Check bot latency." },
        { name: "Crypto", value: "`/addy set|get` — Save or retrieve a public wallet address.\n`/balance eth|ltc|sol|usdt-bep20` — Check a wallet balance.\n`/price` — Current coin price.\n`/convert` — Convert crypto and fiat currencies.\n`/txid btc|eth|ltc|sol|usdt-bep20` — Look up a transaction." },
        { name: "Reminders", value: "`/reminder create` — Schedule a DM reminder.\n`/reminder list` — View pending reminders.\n`/reminder delete` — Delete one reminder.\n`/reminder nuke` — Cancel all your pending reminders." },
        { name: "Templates", value: "`/template create` — Save a reusable message.\n`/template edit` — Update a saved message.\n`/template list` — Preview your templates.\n`/template send` — Post a saved message.\n`/template delete` and `/template nuke` — Remove templates." },
        { name: "User utilities", value: "`/avatar` — View an avatar.\n`/banner` — View a profile banner.\n`/userinfo` — View public user information." },
        { name: "Fun", value: "`/coinflip` — Flip a coin.\n`/dad-joke` and `/joke` — Get jokes.\n`/cat-fact`, `/dog-fact`, `/fact` — Get random facts.\n`/dictionary` — Look up an English word." },
        { name: "Tools", value: "`/binary`, `/math`, `/sanitize-url`, `/encrypt`, `/decrypt`, `/2fa`, `/qr`, `/figlet`, `/image`, `/enlarge`, `/replace`, `/query-link`, `/tinyurl`, `/translate`, `/wikipedia`." },
        { name: "Owner", value: "`/say` — Send a message as the bot (authorized owners only)." }
      ).setFooter({ text: "More feature modules are being added." });
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
export default command;
