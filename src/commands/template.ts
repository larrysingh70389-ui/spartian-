import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { database } from "../database/index.js";
import { normalizeTemplateName, validateTemplateContent } from "../utils/templates.js";
import type { Command } from "./types.js";

interface TemplateRow { id: number; name: string; content: string; created_at: number; updated_at: number; }

const data = new SlashCommandBuilder().setName("template").setDescription("Manage your reusable message templates.")
  .addSubcommand(sub => sub.setName("create").setDescription("Create a message template.")
    .addStringOption(o => o.setName("name").setDescription("Template name.").setRequired(true).setMaxLength(32))
    .addStringOption(o => o.setName("content").setDescription("Message content to save.").setRequired(true).setMaxLength(1800)))
  .addSubcommand(sub => sub.setName("edit").setDescription("Edit one of your message templates.")
    .addStringOption(o => o.setName("name").setDescription("Existing template name.").setRequired(true).setMaxLength(32))
    .addStringOption(o => o.setName("content").setDescription("New message content.").setRequired(true).setMaxLength(1800)))
  .addSubcommand(sub => sub.setName("delete").setDescription("Delete one of your templates.")
    .addStringOption(o => o.setName("name").setDescription("Template name.").setRequired(true).setMaxLength(32)))
  .addSubcommand(sub => sub.setName("list").setDescription("List and preview your templates."))
  .addSubcommand(sub => sub.setName("nuke").setDescription("Delete all your templates.")
    .addBooleanOption(o => o.setName("confirm").setDescription("Confirm deleting all your templates.").setRequired(true)))
  .addSubcommand(sub => sub.setName("send").setDescription("Send one of your saved templates.")
    .addStringOption(o => o.setName("name").setDescription("Template name.").setRequired(true).setMaxLength(32)));

const find = database.prepare("SELECT id, name, content, created_at, updated_at FROM templates WHERE user_id = ? AND name = ? COLLATE NOCASE");
const count = database.prepare("SELECT COUNT(*) AS total FROM templates WHERE user_id = ?");
const insert = database.prepare("INSERT INTO templates (user_id, name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
const update = database.prepare("UPDATE templates SET content = ?, updated_at = ? WHERE user_id = ? AND name = ? COLLATE NOCASE");
const remove = database.prepare("DELETE FROM templates WHERE user_id = ? AND name = ? COLLATE NOCASE");
const list = database.prepare("SELECT id, name, content, created_at, updated_at FROM templates WHERE user_id = ? ORDER BY name COLLATE NOCASE LIMIT 25");
const clear = database.prepare("DELETE FROM templates WHERE user_id = ?");

const command: Command = {
  data,
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (action === "create") {
      let name: string;
      let content: string;
      try {
        name = normalizeTemplateName(interaction.options.getString("name", true));
        content = validateTemplateContent(interaction.options.getString("content", true));
      } catch (error) {
        await interaction.reply({ content: error instanceof Error ? error.message : "Invalid template.", ephemeral: true });
        return;
      }
      if ((count.get(userId) as { total: number }).total >= 25) {
        await interaction.reply({ content: "You can save up to 25 templates. Delete one before creating another.", ephemeral: true });
        return;
      }
      if (find.get(userId, name)) {
        await interaction.reply({ content: "A template with that name already exists. Use /template edit to change it.", ephemeral: true });
        return;
      }
      const now = Date.now();
      insert.run(userId, name, content, now, now);
      await interaction.reply({ content: `✅ Template **${name}** created.`, ephemeral: true });
      return;
    }

    if (action === "edit") {
      let name: string;
      let content: string;
      try {
        name = normalizeTemplateName(interaction.options.getString("name", true));
        content = validateTemplateContent(interaction.options.getString("content", true));
      } catch (error) {
        await interaction.reply({ content: error instanceof Error ? error.message : "Invalid template.", ephemeral: true });
        return;
      }
      const result = update.run(content, Date.now(), userId, name);
      await interaction.reply({ content: result.changes ? `✏️ Template **${name}** updated.` : "I couldn't find a template with that name belonging to you.", ephemeral: true });
      return;
    }

    if (action === "delete") {
      let name: string;
      try { name = normalizeTemplateName(interaction.options.getString("name", true)); }
      catch (error) { await interaction.reply({ content: error instanceof Error ? error.message : "Invalid name.", ephemeral: true }); return; }
      const result = remove.run(userId, name);
      await interaction.reply({ content: result.changes ? `🗑️ Template **${name}** deleted.` : "I couldn't find a template with that name belonging to you.", ephemeral: true });
      return;
    }

    if (action === "list") {
      const templates = list.all(userId) as TemplateRow[];
      if (!templates.length) {
        await interaction.reply({ content: "You haven't created any templates yet.", ephemeral: true });
        return;
      }
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("Your message templates")
        .setDescription(templates.map(item => `**${item.name}**\n${item.content.replace(/\n/g, " ").slice(0, 110)}`).join("\n\n"))
        .setFooter({ text: `${templates.length}/25 templates · Use /template send to post one.` });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (action === "send") {
      let name: string;
      try { name = normalizeTemplateName(interaction.options.getString("name", true)); }
      catch (error) { await interaction.reply({ content: error instanceof Error ? error.message : "Invalid name.", ephemeral: true }); return; }
      const template = find.get(userId, name) as TemplateRow | undefined;
      if (!template) {
        await interaction.reply({ content: "I couldn't find a template with that name belonging to you.", ephemeral: true });
        return;
      }
      await interaction.reply({ content: template.content, allowedMentions: { parse: [] } });
      return;
    }

    if (!interaction.options.getBoolean("confirm", true)) {
      await interaction.reply({ content: "Nothing was deleted. Run /template nuke again with confirm enabled to delete all your templates.", ephemeral: true });
      return;
    }
    const result = clear.run(userId);
    await interaction.reply({ content: `🗑️ Deleted **${result.changes}** template(s).`, ephemeral: true });
  }
};
export default command;
