import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import type { MessageMentionOptions } from 'discord.js';
import { requireOwner } from './authorization.js';
import type { SpartianCommand } from './types.js';

export function sayAllowedMentions(
  explicitlyAuthorized: boolean,
  canMentionEveryone: boolean
): MessageMentionOptions {
  if (!explicitlyAuthorized) {
    return { parse: [], repliedUser: false };
  }
  return {
    parse: canMentionEveryone ? ['users', 'roles', 'everyone'] : ['users', 'roles'],
    repliedUser: false
  };
}

export const sayCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('say')
    .setDescription('Owner-only: send a plain message as SPARTIAN.')
    .addStringOption(option => option
      .setName('message')
      .setDescription('The exact message to send.')
      .setMinLength(1)
      .setMaxLength(2000)
      .setRequired(true))
    .addChannelOption(option => option
      .setName('channel')
      .setDescription('Send to another text channel (requires Manage Messages).')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addBooleanOption(option => option
      .setName('allow_mentions')
      .setDescription('Allow user/role mentions; requires Manage Messages.')),
  async execute(interaction) {
    if (!await requireOwner(interaction)) return;
    if (!interaction.inGuild()) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }

    const message = interaction.options.getString('message', true);
    if (message.length < 1 || message.length > 2000) {
      await interaction.reply({ content: 'Messages must contain between 1 and 2000 characters.', ephemeral: true });
      return;
    }

    const requestedChannel = interaction.options.getChannel('channel');
    const target = requestedChannel ?? interaction.channel;
    if (!target || !('send' in target) || typeof target.send !== 'function') {
      await interaction.reply({ content: 'I cannot send messages in that channel.', ephemeral: true });
      return;
    }

    const permissions = interaction.memberPermissions;
    if (requestedChannel && requestedChannel.id !== interaction.channelId
      && !permissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({
        content: 'Manage Messages permission is required to choose another channel.',
        ephemeral: true
      });
      return;
    }

    const explicitlyAuthorized = interaction.options.getBoolean('allow_mentions') ?? false;
    if (explicitlyAuthorized && !permissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({
        content: 'Manage Messages permission is required to allow mentions.',
        ephemeral: true
      });
      return;
    }

    const allowedMentions = sayAllowedMentions(
      explicitlyAuthorized,
      (permissions?.has(PermissionFlagsBits.MentionEveryone) ?? false)
        && interaction.appPermissions.has(PermissionFlagsBits.MentionEveryone)
    );

    await interaction.deferReply({ ephemeral: true });
    await target.send({ content: message, allowedMentions });
    await interaction.deleteReply();
  }
};
