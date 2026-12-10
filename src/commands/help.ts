import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";

const command: Command = {
  data: new SlashCommandBuilder().setName("help").setDescription("Show available Spartian commands."),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("SPARTIAN — Help")
      .setDescription("Utility, fun and tool commands currently available.")
      .addFields(
        { name: "General", value: "`/help` — Show this help menu.\n`/ping` — Check bot latency." },
        { name: "User utilities", value: "`/avatar` — View an avatar.\n`/banner` — View a profile banner.\n`/userinfo` — View public user information." },
        { name: "Fun", value: "`/coinflip` — Flip a coin.\n`/dad-joke` — Get a dad joke.\n`/joke` — Get a random joke.\n`/cat-fact` and `/dog-fact` — Animal facts.\n`/fact` — Get a random fact.\n`/dictionary` — Look up a word." },
        { name: "Tools", value: "`/binary` — Convert text and binary.\n`/encrypt` and `/decrypt` — Password-based authenticated encryption.\n`/2fa` — Generate a local TOTP code.\n`/qr` — Generate text, URL, UPI, crypto, eSewa or PayPal QR codes.\n`/figlet` — Render large ASCII text.\n`/image` — Invert or rotate an uploaded image.\n`/enlarge` — Resize an uploaded image to a larger width.\n`/math` — Safely calculate an expression.\n`/sanitize-url` — Remove common tracking parameters." },
        { name: "Owner", value: "`/say` — Send a message as the bot (authorized owners only)." }
      )
      .setFooter({ text: "More feature modules are being added." });
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
export default command;
