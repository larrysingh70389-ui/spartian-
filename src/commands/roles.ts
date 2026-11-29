import {
  ChannelType,
  DiscordAPIError,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import {
  addAutoRole,
  createReactionRole,
  getAutoRoleConfiguration,
  getDatabase,
  getReactionRole,
  listReactionRoles,
  removeAutoRole,
  removeReactionRole,
  setAutoRoleEnabled
} from '../database/index.js';
import { logger } from '../logger.js';
import {
  requireManageGuild,
  requireRoleManagement,
  roleIsConfigurable
} from './server-admin-utils.js';
import type { SpartianCommand } from './types.js';

function createAutoroleCommand(): SpartianCommand {
  return {
    data: new SlashCommandBuilder()
      .setName('autorole')
      .setDescription('Configure roles automatically assigned to new members.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(subcommand => subcommand
        .setName('enable')
        .setDescription('Enable configured automatic roles.'))
      .addSubcommand(subcommand => subcommand
        .setName('disable')
        .setDescription('Disable automatic roles.'))
      .addSubcommand(subcommand => subcommand
        .setName('set')
        .setDescription('Add a role to the automatic role list.')
        .addRoleOption(option => option.setName('role').setDescription('Role to assign').setRequired(true)))
      .addSubcommand(subcommand => subcommand
        .setName('remove')
        .setDescription('Remove a role from the automatic role list.')
        .addRoleOption(option => option.setName('role').setDescription('Role to remove').setRequired(true)))
      .addSubcommand(subcommand => subcommand
        .setName('status')
        .setDescription('View automatic role settings.')),
    async execute(interaction) {
      if (!await requireManageGuild(interaction)) return;
      const guild = interaction.guild!;
      const database = getDatabase();
      const subcommand = interaction.options.getSubcommand();

      if (subcommand === 'status') {
        const configuration = getAutoRoleConfiguration(database, guild.id);
        const roleLines = configuration.roleIds.map(roleId => `<@&${roleId}>`);
        const roles = roleLines.length
          ? `${roleLines.slice(0, 40).join('\n')}${roleLines.length > 40 ? `\n…and ${roleLines.length - 40} more.` : ''}`.slice(0, 1024)
          : 'No roles configured.';
        await interaction.reply({
          embeds: [new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('SPARTIAN automatic roles')
            .addFields(
              { name: 'Enabled', value: configuration.enabled ? 'Yes' : 'No', inline: true },
              { name: 'Roles', value: roles, inline: false }
            )],
          allowedMentions: { parse: [] },
          ephemeral: true
        });
        return;
      }

      if (subcommand === 'disable') {
        setAutoRoleEnabled(database, guild.id, false);
        await interaction.reply({ content: 'Automatic roles are disabled.', ephemeral: true });
        return;
      }

      if (subcommand === 'remove') {
        const role = interaction.options.getRole('role', true);
        const removed = removeAutoRole(database, guild.id, role.id);
        await interaction.reply({
          content: removed ? `Removed <@&${role.id}> from automatic roles.` : 'That role was not configured.',
          allowedMentions: { parse: [] },
          ephemeral: true
        });
        return;
      }

      if (!await requireRoleManagement(interaction)) return;

      if (subcommand === 'enable') {
        const configuration = getAutoRoleConfiguration(database, guild.id);
        if (configuration.roleIds.length === 0) {
          await interaction.reply({
            content: 'Add at least one role with /autorole set before enabling automatic roles.',
            ephemeral: true
          });
          return;
        }
        const availableRoles = await guild.roles.fetch();
        const invalidRoleId = configuration.roleIds.find(roleId => {
          const role = availableRoles.get(roleId);
          return !role || role.id === guild.id || role.managed || !role.editable;
        });
        if (invalidRoleId) {
          await interaction.reply({
            content: `SPARTIAN cannot assign configured role ${invalidRoleId}. Remove it or move SPARTIAN’s highest role above it before enabling automatic roles.`,
            ephemeral: true
          });
          return;
        }
        setAutoRoleEnabled(database, guild.id, true);
        await interaction.reply({ content: 'Automatic roles are enabled.', ephemeral: true });
        return;
      }

      const selectedRole = interaction.options.getRole('role', true);
      const role = await guild.roles.fetch(selectedRole.id);
      if (!role) {
        await interaction.reply({ content: 'That role is no longer available.', ephemeral: true });
        return;
      }
      const administrator = await guild.members.fetch(interaction.user.id);
      if (!roleIsConfigurable(role, administrator, guild.id, guild.ownerId)) {
        await interaction.reply({
          content: 'SPARTIAN and your highest role must be above the selected role; managed and @everyone roles cannot be assigned.',
          ephemeral: true
        });
        return;
      }
      const added = addAutoRole(database, guild.id, role.id, interaction.user.id);
      await interaction.reply({
        content: added ? `Added <@&${role.id}> to automatic roles.` : 'That role is already configured.',
        allowedMentions: { parse: [] },
        ephemeral: true
      });
    }
  };
}

interface ParsedReactionEmoji {
  key: string;
  input: string;
}

function parseReactionEmoji(input: string): ParsedReactionEmoji | undefined {
  const value = input.trim();
  const custom = value.match(/^<a?:[a-zA-Z0-9_]{2,32}:(\d{17,20})>$/);
  if (custom) return { key: `custom:${custom[1]}`, input: value };
  if (value.length > 0 && value.length <= 32 && !/[<>]/.test(value)) {
    return { key: `unicode:${value}`, input: value };
  }
  return undefined;
}

function createReactionRoleCommand(): SpartianCommand {
  return {
    data: new SlashCommandBuilder()
      .setName('reactionrole')
      .setDescription('Configure reaction-based role assignments.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(subcommand => subcommand
        .setName('create')
        .setDescription('Bind a reaction on a message to a role.')
        .addChannelOption(option => option
          .setName('channel')
          .setDescription('Channel containing the target message.')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true))
        .addStringOption(option => option
          .setName('message_id')
          .setDescription('ID of the target message.')
          .setMinLength(17)
          .setMaxLength(20)
          .setRequired(true))
        .addStringOption(option => option
          .setName('emoji')
          .setDescription('Unicode emoji or custom emoji such as <:name:id>.')
          .setMaxLength(64)
          .setRequired(true))
        .addRoleOption(option => option
          .setName('role')
          .setDescription('Role to assign when members react.')
          .setRequired(true)))
      .addSubcommand(subcommand => subcommand
        .setName('remove')
        .setDescription('Remove a reaction-role mapping.')
        .addStringOption(option => option
          .setName('message_id')
          .setDescription('ID of the configured message.')
          .setMinLength(17)
          .setMaxLength(20)
          .setRequired(true))
        .addStringOption(option => option
          .setName('emoji')
          .setDescription('Unicode emoji or custom emoji used by the mapping.')
          .setMaxLength(64)
          .setRequired(true)))
      .addSubcommand(subcommand => subcommand
        .setName('list')
        .setDescription('List reaction-role mappings.')),
    async execute(interaction) {
      if (!await requireManageGuild(interaction)) return;
      const guild = interaction.guild!;
      const database = getDatabase();
      const subcommand = interaction.options.getSubcommand();

      if (subcommand === 'list') {
        const mappings = listReactionRoles(database, guild.id);
        const description = mappings.length
          ? mappings.slice(0, 40).map(mapping =>
            `${mapping.emoji_display} → <@&${mapping.role_id}> in <#${mapping.channel_id}> (message \`${mapping.message_id}\`)`
          ).join('\n')
          : 'No reaction-role mappings are configured.';
        await interaction.reply({
          embeds: [new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('SPARTIAN reaction roles')
            .setDescription(description.slice(0, 4000))],
          allowedMentions: { parse: [] },
          ephemeral: true
        });
        return;
      }

      const messageId = interaction.options.getString('message_id', true).trim();
      if (!/^\d{17,20}$/.test(messageId)) {
        await interaction.reply({ content: 'Message IDs must be valid Discord snowflakes.', ephemeral: true });
        return;
      }
      const emoji = parseReactionEmoji(interaction.options.getString('emoji', true));
      if (!emoji) {
        await interaction.reply({ content: 'Provide a valid Unicode or custom emoji.', ephemeral: true });
        return;
      }

      if (subcommand === 'remove') {
        const removed = removeReactionRole(database, guild.id, messageId, emoji.key);
        await interaction.reply({
          content: removed ? 'Reaction-role mapping removed.' : 'No matching reaction-role mapping was found.',
          ephemeral: true
        });
        return;
      }

      if (!await requireRoleManagement(interaction)) return;
      const selectedChannel = interaction.options.getChannel('channel', true);
      const channel = await guild.channels.fetch(selectedChannel.id);
      if (!channel) {
        await interaction.reply({ content: 'That channel is no longer available.', ephemeral: true });
        return;
      }
      if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
        await interaction.reply({ content: 'Choose a server text or announcement channel.', ephemeral: true });
        return;
      }
      const selectedRole = interaction.options.getRole('role', true);
      const role = await guild.roles.fetch(selectedRole.id);
      if (!role) {
        await interaction.reply({ content: 'That role is no longer available.', ephemeral: true });
        return;
      }
      const administrator = await guild.members.fetch(interaction.user.id);
      if (!roleIsConfigurable(role, administrator, guild.id, guild.ownerId)) {
        await interaction.reply({
          content: 'SPARTIAN and your highest role must be above the selected role; managed and @everyone roles cannot be assigned.',
          ephemeral: true
        });
        return;
      }
      if (getReactionRole(database, guild.id, messageId, emoji.key)) {
        await interaction.reply({ content: 'That reaction-role mapping already exists.', ephemeral: true });
        return;
      }

      const botMember = guild.members.me ?? await guild.members.fetchMe();
      const channelPermissions = channel.permissionsFor(botMember);
      if (!channelPermissions?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AddReactions
      ])) {
        await interaction.reply({
          content: 'SPARTIAN needs View Channel, Read Message History, and Add Reactions permissions in that channel.',
          ephemeral: true
        });
        return;
      }

      const message = await channel.messages.fetch(messageId).catch((error: unknown) => {
        if (error instanceof DiscordAPIError && (error.code === 10008 || error.code === 10003)) return null;
        throw error;
      });
      if (!message) {
        await interaction.reply({ content: 'That message is unavailable in the selected channel.', ephemeral: true });
        return;
      }

      let reaction;
      try {
        reaction = await message.react(emoji.input);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        logger.warn('Reaction-role setup could not add the configured emoji', {
          guildId: guild.id,
          channelId: channel.id,
          messageId,
          discordCode: error.code
        });
        await interaction.reply({
          content: 'Discord could not add that reaction. Check the emoji and SPARTIAN’s Add Reactions permission.',
          ephemeral: true
        });
        return;
      }

      const emojiKey = reaction.emoji.id
        ? `custom:${reaction.emoji.id}`
        : `unicode:${reaction.emoji.name ?? emoji.input}`;
      const created = createReactionRole(database, {
        guild_id: guild.id,
        channel_id: channel.id,
        message_id: message.id,
        emoji_key: emojiKey,
        emoji_display: reaction.emoji.toString(),
        role_id: role.id,
        created_by: interaction.user.id
      });
      await interaction.reply({
        content: created ? `Reaction ${reaction.emoji.toString()} now assigns <@&${role.id}>.` : 'That reaction-role mapping already exists.',
        allowedMentions: { parse: [] },
        ephemeral: true
      });
    }
  };
}

export const autoroleCommand = createAutoroleCommand();
export const reactionRoleCommand = createReactionRoleCommand();
