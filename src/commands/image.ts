import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import type { Command } from "./types.js";
import { imageTransformUrl, validateImageAttachment, type ImageTransform } from "../utils/image.js";

const transforms: ImageTransform[] = ["invert", "rotate-down", "rotate-left", "rotate-right", "rotate-up"];
const data = new SlashCommandBuilder().setName("image").setDescription("Transform an uploaded image.");
for (const transform of transforms) {
  data.addSubcommand((subcommand) => subcommand
    .setName(transform)
    .setDescription(transform === "invert" ? "Invert image colours." : `Rotate the image ${transform.replace("rotate-", "")}.`)
    .addAttachmentOption((option) => option.setName("image").setDescription("Image uploaded to Discord.").setRequired(true)));
}

const command: Command = {
  data,
  async execute(interaction) {
    const transform = interaction.options.getSubcommand() as ImageTransform;
    const attachment = interaction.options.getAttachment("image", true);
    try {
      validateImageAttachment(attachment.contentType, attachment.size);
      const imageUrl = imageTransformUrl(attachment.url, transform);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Image: ${transform.replaceAll("-", " ")}`)
        .setImage(imageUrl)
        .setFooter({ text: "Image processing uses wsrv.nl. The uploaded image URL is sent to that third-party service." });
      await interaction.reply({ embeds: [embed] });
    } catch (error) {
      await interaction.reply({ content: error instanceof Error ? error.message : "Could not process this image.", ephemeral: true });
    }
  }
};

export default command;
