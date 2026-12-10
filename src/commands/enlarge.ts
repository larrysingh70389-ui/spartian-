import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";
import { imageEnlargeUrl, validateImageAttachment } from "../utils/image.js";
const command: Command = {
  data: new SlashCommandBuilder().setName("enlarge").setDescription("Resize an uploaded image to a larger width.")
    .addAttachmentOption((option) => option.setName("image").setDescription("Image uploaded to Discord.").setRequired(true))
    .addIntegerOption((option) => option.setName("width").setDescription("Output width in pixels (512–4096).").setMinValue(512).setMaxValue(4096).setRequired(false)),
  async execute(interaction) {
    const attachment = interaction.options.getAttachment("image", true);
    const width = interaction.options.getInteger("width") ?? 2048;
    try {
      validateImageAttachment(attachment.contentType, attachment.size);
      const imageUrl = imageEnlargeUrl(attachment.url, width);
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`Enlarged image · ${width}px wide`).setImage(imageUrl)
        .setFooter({ text: "Resize-based enlargement, not AI super-resolution. wsrv.nl receives the Discord image URL." });
      await interaction.reply({ embeds: [embed] });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not enlarge this image.", ephemeral: true });
    }
  }
};
export default command;
