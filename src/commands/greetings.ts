import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type GuildTextBasedChannel
} from 'discord.js';
import type { GreetingKind } from '../database/index.js';
import { getDatabase, getGreetingSettings, updateGreetingSettings } from '../database/index.js';
import { deliverGreeting } from '../greetings/handler.js';
import { requireManageGuild } from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

function createGreetingCommand(kind: GreetingKind): SpartianCommand {
  const displayName = kind === 'welcome' ? 'welcome' : 'goodbye';
  const data = new SlashCommandBuilder()
    .setName(displayName)
    .setDescription(`Configure SPARTIAN ${kind} messages.`)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('enable')
      .setDescription(`Enable ${kind} messages.`))
    .addSubcommand(subcommand => subcommand
      .setName('disable')
      .setDescription(`Disable ${kind} messages.`))
    .addSubcommand(subcommand => subcommand
      .setName('config')
      .setDescription(`View or update ${kind} message settings.`)
      .addChannelOption(option => option
        .setName('channel')
        .setDescription('Text channel where messages should be sent.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption(option => option
        .setName('message')
        .setDescription(`Template variables: {username}, {server}, {memberCount}${kind === 'welcome' ? ', {userMention}' : ''}.`)
        .setMinLength(1)
        .setMaxLength(2000))
      .addBooleanOption(option => option
        .setName('embed')
        .setDescription('Send the message as a branded embed.'))
      .addStringOption(option => option
        .setName('image_url')
        .setDescription('Optional HTTPS image URL for the embed.')
        .setMaxLength(2048))
      .addBooleanOption(option => option
        .setName('clear_channel')
        .setDescription('Remove the configured channel.'))
      .addBooleanOption(option => option
        .setName('clear_message')
        .setDescription('Restore the default message template.'))
      .addBooleanOption(option => option
        .setName('clear_image')
        .setDescription('Remove the configured image.')))
    .addSubcommand(subcommand => subcommand
      .setName('test')
      .setDescription(`Send a private test of the ${kind} message.`));

  return {
    data,
    async execute(interaction) {
      if (!await requireManageGuild(interaction)) return;
      const guild = interaction.guild!;
      const database = getDatabase();
      const subcommand = interaction.options.getSubcommand();

      if (subcommand === 'enable' || subcommand === 'disable') {
        const settings = updateGreetingSettings(database, guild.id, kind, {
          enabled: subcommand === 'enable'
        });
        await interaction.reply({
          content: `${kind === 'welcome' ? 'Welcome' : 'Goodbye'} messages are now ${settings.enabled ? 'enabled' : 'disabled'}.`,
          ephemeral: true
        });
        return;
      }

      const settings = getGreetingSettings(database, guild.id, kind);
      if (subcommand === 'config') {
        const channel = interaction.options.getChannel('channel');
        const message = interaction.options.getString('message');
        const embed = interaction.options.getBoolean('embed');
        const imageUrl = interaction.options.getString('image_url');
        const clearChannel = interaction.options.getBoolean('clear_channel') === true;
        const clearMessage = interaction.options.getBoolean('clear_message') === true;
        const clearImage = interaction.options.getBoolean('clear_image') === true;
        const hasUpdate = channel !== null || message !== null || embed !== null || imageUrl !== null
          || clearChannel || clearMessage || clearImage;

        if (!hasUpdate) {
          await interaction.reply({
            embeds: [new EmbedBuilder()
              .setColor(0x5865f2)
              .setTitle(`SPARTIAN ${kind} settings`)
              .addFields(
                { name: 'Enabled', value: settings.enabled ? 'Yes' : 'No', inline: true },
                { name: 'Channel', value: settings.channelId ? `<#${settings.channelId}>` : 'Not set', inline: true },
                { name: 'Embed', value: settings.embedEnabled ? 'Yes' : 'No', inline: true },
                { name: 'Message', value: settings.messageTemplate ?? 'Default', inline: false },
                { name: 'Image', value: settings.imageUrl ?? 'Not set', inline: false }
              )],
            ephemeral: true
          });
          return;
        }

        if ((channel && clearChannel) || (message !== null && clearMessage) || (imageUrl !== null && clearImage)) {
          await interaction.reply({
            content: 'Choose either a value or its clear option, not both.',
            ephemeral: true
          });
          return;
        }

        if (channel && channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
          await interaction.reply({ content: 'Choose a server text or announcement channel.', ephemeral: true });
          return;
        }

        let validatedImageUrl: string | null | undefined;
        if (imageUrl !== null) {
          try {
            const parsedUrl = new URL(imageUrl);
            if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
              throw new Error('Unsupported image URL.');
            }
            validatedImageUrl = parsedUrl.toString();
          } catch {
            await interaction.reply({
              content: 'Image URLs must be valid HTTPS URLs.',
              ephemeral: true
            });
            return;
          }
        }

        const nextEmbedEnabled = embed ?? (imageUrl !== null ? true : settings.embedEnabled);
        const nextImageUrl = clearImage ? null : validatedImageUrl ?? settings.imageUrl;
        if (!nextEmbedEnabled && nextImageUrl) {
          await interaction.reply({
            content: 'Clear the image or enable embeds before disabling embeds.',
            ephemeral: true
          });
          return;
        }

        const targetChannel = channel as GuildTextBasedChannel | null;
        if (targetChannel) {
          const botMember = guild.members.me ?? await guild.members.fetchMe();
          const channelPermissions = targetChannel.permissionsFor(botMember);
          if (!channelPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
            await interaction.reply({
              content: 'SPARTIAN needs View Channel and Send Messages permissions in that channel.',
              ephemeral: true
            });
            return;
          }
          if ((nextEmbedEnabled || nextImageUrl) && !channelPermissions.has(PermissionFlagsBits.EmbedLinks)) {
            await interaction.reply({
              content: 'SPARTIAN needs Embed Links permission in that channel.',
              ephemeral: true
            });
            return;
          }
        }

        const updated = updateGreetingSettings(database, guild.id, kind, {
          ...(channel ? { channelId: channel.id } : {}),
          ...(clearChannel ? { channelId: null } : {}),
          ...(message !== null ? { messageTemplate: message } : {}),
          ...(clearMessage ? { messageTemplate: null } : {}),
          ...(embed !== null ? { embedEnabled: embed } : {}),
          ...(validatedImageUrl !== undefined ? { imageUrl: validatedImageUrl } : {}),
          ...(clearImage ? { imageUrl: null } : {}),
          ...(imageUrl !== null && embed === null && !settings.embedEnabled ? { embedEnabled: true } : {})
        });
        await interaction.reply({
          content: `${kind === 'welcome' ? 'Welcome' : 'Goodbye'} settings updated${updated.channelId ? ` for <#${updated.channelId}>` : ''}.`,
          ephemeral: true
        });
        return;
      }

      if (!settings.channelId) {
        await interaction.reply({
          content: `Set a ${kind} channel with /${kind} config before testing.`,
          ephemeral: true
        });
        return;
      }

      const result = await deliverGreeting(guild, kind, { ...settings, enabled: true }, {
        username: interaction.user.username,
        server: guild.name,
        memberCount: guild.memberCount,
        userId: interaction.user.id
      });
      if (result !== 'sent') {
        await interaction.reply({
          content: 'The configured channel is unavailable or SPARTIAN lacks permission to send there.',
          ephemeral: true
        });
        return;
      }
      await interaction.reply({
        content: `${kind === 'welcome' ? 'Welcome' : 'Goodbye'} test sent to <#${settings.channelId}>.`,
        ephemeral: true
      });
    }
  };
}

export const welcomeCommand = createGreetingCommand('welcome');
export const goodbyeCommand = createGreetingCommand('goodbye');
