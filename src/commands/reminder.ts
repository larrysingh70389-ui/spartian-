import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { database } from "../database/index.js";
import { parseReminderDuration } from "../utils/reminders.js";
import type { Command } from "./types.js";

interface ReminderRow { id: number; message: string; remind_at: number; status: "pending" | "sent" | "failed" | "cancelled"; }
const data = new SlashCommandBuilder().setName("reminder").setDescription("Create and manage your personal reminders.")
  .addSubcommand(sub => sub.setName("create").setDescription("Schedule a personal DM reminder.")
    .addStringOption(o => o.setName("in").setDescription("When: 10m, 2h, 1d (maximum 30 days).").setRequired(true).setMaxLength(20))
    .addStringOption(o => o.setName("message").setDescription("What should I remind you about?").setRequired(true).setMaxLength(500)))
  .addSubcommand(sub => sub.setName("list").setDescription("List your pending reminders."))
  .addSubcommand(sub => sub.setName("delete").setDescription("Delete one of your pending reminders.")
    .addIntegerOption(o => o.setName("id").setDescription("Reminder ID.").setRequired(true).setMinValue(1)))
  .addSubcommand(sub => sub.setName("nuke").setDescription("Cancel all your pending reminders.")
    .addBooleanOption(o => o.setName("confirm").setDescription("Confirm deleting all your pending reminders.").setRequired(true)));

const insert = database.prepare("INSERT INTO reminders (user_id, message, remind_at, created_at) VALUES (?, ?, ?, ?)");
const list = database.prepare("SELECT id, message, remind_at, status FROM reminders WHERE user_id = ? AND status = 'pending' ORDER BY remind_at ASC LIMIT 20");
const count = database.prepare("SELECT COUNT(*) AS total FROM reminders WHERE user_id = ? AND status = 'pending'");
const remove = database.prepare("UPDATE reminders SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'");
const clear = database.prepare("UPDATE reminders SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'");

const command: Command = {
  data,
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    if (subcommand === "create") {
      const duration = interaction.options.getString("in", true);
      const message = interaction.options.getString("message", true).trim();
      if (!message) { await interaction.reply({ content: "Reminder message cannot be empty.", ephemeral: true }); return; }
      let remindAt: number;
      try { remindAt = parseReminderDuration(duration); }
      catch (error) { await interaction.reply({ content: error instanceof Error ? error.message : "Invalid reminder duration.", ephemeral: true }); return; }
      const total = (count.get(userId) as { total: number }).total;
      if (total >= 20) { await interaction.reply({ content: "You can have up to 20 pending reminders. Delete one before creating another.", ephemeral: true }); return; }
      const result = insert.run(userId, message, remindAt, Date.now());
      await interaction.reply({ content: `✅ Reminder **#${result.lastInsertRowid}** saved. I will DM you <t:${Math.floor(remindAt / 1000)}:R>.\n_Keep DMs from this bot enabled._`, ephemeral: true });
      return;
    }
    if (subcommand === "list") {
      const reminders = list.all(userId) as ReminderRow[];
      if (!reminders.length) { await interaction.reply({ content: "You have no pending reminders.", ephemeral: true }); return; }
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("Your reminders")
        .setDescription(reminders.map(item => `**#${item.id}** · <t:${Math.floor(item.remind_at / 1000)}:R>\n${item.message.replace(/\n/g, " ").slice(0, 350)}`).join("\n\n"));
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (subcommand === "delete") {
      const id = interaction.options.getInteger("id", true);
      const result = remove.run(id, userId);
      await interaction.reply({ content: result.changes ? `🗑️ Reminder **#${id}** deleted.` : "I could not find a pending reminder with that ID belonging to you.", ephemeral: true });
      return;
    }
    const confirmed = interaction.options.getBoolean("confirm", true);
    if (!confirmed) { await interaction.reply({ content: "Nothing was deleted. Run this command again with confirm enabled to cancel all your pending reminders.", ephemeral: true }); return; }
    const result = clear.run(userId);
    await interaction.reply({ content: `🗑️ Cancelled **${result.changes}** pending reminder(s).`, ephemeral: true });
  }
};
export default command;
