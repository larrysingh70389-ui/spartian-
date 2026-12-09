import {
  EmbedBuilder,
  SlashCommandBuilder
} from 'discord.js';
import type { GuildMember, User } from 'discord.js';
import { enforceCommandCooldown } from './cooldowns.js';
import type { SpartianCommand } from './types.js';

const blue = 0x5865f2;

function requestedBy(interactionUser: User): { text: string; iconURL: string } {
  return {
    text: `Requested by ${interactionUser.tag}`,
    iconURL: interactionUser.displayAvatarURL()
  };
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'status' in error
    && error.status === 404;
}

function displayRoles(member: GuildMember): string {
  const roles = member.roles.cache
    .filter(role => role.id !== member.guild.id)
    .sort((left, right) => right.position - left.position)
    .map(role => `<@&${role.id}>`);
  const value = roles.join(', ') || 'No roles';
  return value.length > 1024 ? `${value.slice(0, 1021)}...` : value;
}

export const avatarCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription("Show a user's avatar.")
    .addUserOption(option => option
      .setName('user')
      .setDescription('The user whose avatar to show.')),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'avatar', 5_000)) return;
    const target = interaction.options.getUser('user') ?? interaction.user;
    const avatarUrl = target.displayAvatarURL({ size: 1024 });
    const embed = new EmbedBuilder()
      .setColor(blue)
      .setTitle(`${target.tag}'s avatar`)
      .setImage(avatarUrl)
      .setFooter(requestedBy(interaction.user));
    await interaction.reply({ embeds: [embed] });
  }
};

export const bannerCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('banner')
    .setDescription("Show a user's profile banner.")
    .addUserOption(option => option
      .setName('user')
      .setDescription('The user whose banner to show.')),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'banner', 5_000)) return;
    const selected = interaction.options.getUser('user') ?? interaction.user;
    let target: User;
    try {
      target = await interaction.client.users.fetch(selected.id, { force: true });
    } catch {
      await interaction.reply({
        content: 'Discord could not fetch that user profile. Please try again later.',
        ephemeral: true
      });
      return;
    }

    const bannerUrl = target.bannerURL({ size: 1024 });
    if (!bannerUrl) {
      await interaction.reply({
        content: `${target.tag} does not have a profile banner.`,
        ephemeral: true
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(blue)
      .setTitle(`${target.tag}'s banner`)
      .setImage(bannerUrl)
      .setFooter(requestedBy(interaction.user));
    await interaction.reply({ embeds: [embed] });
  }
};

export const userInfoCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Show information about a Discord user.')
    .addUserOption(option => option
      .setName('user')
      .setDescription('The user to inspect.')),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'userinfo', 5_000)) return;
    const selected = interaction.options.getUser('user') ?? interaction.user;
    let target: User;
    try {
      target = await interaction.client.users.fetch(selected.id, { force: true });
    } catch {
      await interaction.reply({
        content: 'Discord could not fetch that user profile. Please try again later.',
        ephemeral: true
      });
      return;
    }

    let member: GuildMember | undefined;
    const guild = interaction.guild;
    if (guild) {
      try {
        member = await guild.members.fetch(target.id);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }

    const createdAt = Math.floor(target.createdTimestamp / 1000);
    const embed = new EmbedBuilder()
      .setColor(blue)
      .setTitle(`User information: ${target.tag}`)
      .setThumbnail(target.displayAvatarURL({ size: 512 }))
      .addFields(
        { name: 'Username', value: target.username, inline: true },
        { name: 'Display name', value: target.displayName, inline: true },
        { name: 'User ID', value: `\`${target.id}\``, inline: true },
        { name: 'Account', value: target.bot ? 'Bot' : 'User', inline: true },
        { name: 'Created', value: `<t:${createdAt}:F>\n<t:${createdAt}:R>`, inline: true },
        { name: 'Avatar', value: `[Open avatar](${target.displayAvatarURL({ size: 1024 })})`, inline: true }
      );

    const bannerUrl = target.bannerURL({ size: 1024 });
    if (bannerUrl) {
      embed.addFields({ name: 'Banner', value: `[Open banner](${bannerUrl})`, inline: true });
    }
    if (target.accentColor != null) {
      embed.addFields({ name: 'Profile accent', value: `#${target.accentColor.toString(16).padStart(6, '0')}`, inline: true });
    }
    if (member?.joinedTimestamp) {
      embed.addFields(
        { name: 'Joined server', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>`, inline: true },
        { name: 'Roles', value: displayRoles(member), inline: false }
      );
    }
    embed.setFooter(requestedBy(interaction.user));
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};

export const decoCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('deco')
    .setDescription("Show a user's avatar decoration.")
    .addUserOption(option => option
      .setName('user')
      .setDescription('The user whose decoration to show.')),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'deco', 5_000)) return;
    const selected = interaction.options.getUser('user') ?? interaction.user;
    let target: User;
    try {
      target = await interaction.client.users.fetch(selected.id, { force: true });
    } catch {
      await interaction.reply({
        content: 'Discord could not fetch that user profile. Please try again later.',
        ephemeral: true
      });
      return;
    }

    const decorationUrl = target.avatarDecorationURL();
    if (!decorationUrl) {
      await interaction.reply({
        content: `${target.tag} does not have an avatar decoration.`,
        ephemeral: true
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(blue)
      .setTitle(`${target.tag}'s avatar decoration`)
      .setImage(decorationUrl)
      .setDescription(`[Open or download decoration](${decorationUrl})`)
      .setFooter(requestedBy(interaction.user));
    await interaction.reply({ embeds: [embed], ephemeral: true });
  }
};

interface DecorationItem {
  name?: unknown;
  sku?: unknown;
  image?: unknown;
  kind?: unknown;
}

const decorationSearchCache = new Map<string, { expiresAt: number; items: DecorationItem[] }>();

function isDecorationItem(value: unknown): value is DecorationItem {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && (value as Record<string, unknown>).kind === 'Decoration';
}

function decorationImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:'
      || (url.hostname !== 'cdn.discordapp.com' && url.hostname !== 'media.discordapp.net')) {
      return undefined;
    }
    url.searchParams.set('size', '1024');
    return url.toString();
  } catch {
    return undefined;
  }
}

export const decoSearchCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('deco-search')
    .setDescription('Search the Discord shop for avatar decorations.')
    .addStringOption(option => option
      .setName('query')
      .setDescription('The name or part of the decoration name.')
      .setMinLength(2)
      .setMaxLength(64)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'deco-search', 5_000)) return;
    const query = interaction.options.getString('query', true).trim();
    if (query.length < 2 || query.length > 64) {
      await interaction.reply({
        content: 'Search terms must contain between 2 and 64 characters.',
        ephemeral: true
      });
      return;
    }

    const cacheKey = query.toLowerCase();
    const cached = decorationSearchCache.get(cacheKey);
    let items = cached && cached.expiresAt > Date.now() ? cached.items : undefined;
    if (!items) {
      const url = new URL('https://blikk-deco.vercel.app/api/catalog');
      url.searchParams.set('q', query);
      let response: Response;
      try {
        response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      } catch {
        await interaction.reply({
          content: 'The decoration catalog could not be reached. Please try again later.',
          ephemeral: true
        });
        return;
      }
      if (!response.ok) {
        await interaction.reply({
          content: `The decoration catalog returned an error (HTTP ${response.status}). Please try again later.`,
          ephemeral: true
        });
        return;
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        await interaction.reply({
          content: 'The decoration catalog returned an unreadable response.',
          ephemeral: true
        });
        return;
      }

      items = typeof payload === 'object' && payload !== null && 'items' in payload
        && Array.isArray(payload.items)
        ? payload.items.filter(isDecorationItem).slice(0, 5)
        : [];
      if (decorationSearchCache.size >= 256) {
        const oldestKey = decorationSearchCache.keys().next().value;
        if (oldestKey) decorationSearchCache.delete(oldestKey);
      }
      decorationSearchCache.set(cacheKey, { expiresAt: Date.now() + 60 * 60 * 1000, items });
    }
    if (items.length === 0) {
      await interaction.reply({
        content: `No avatar decorations matched “${query}”.`,
        ephemeral: true,
        allowedMentions: { parse: [] }
      });
      return;
    }

    const embeds = items.map((item, index) => {
      const name = typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 256)
        : 'Avatar decoration';
      const embed = new EmbedBuilder()
        .setColor(blue)
        .setTitle(name)
        .setDescription(`Result ${index + 1} of ${items.length}`);
      if (typeof item.sku === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(item.sku)) {
        embed.setURL(`https://discord.com/shop#itemSkuId=${encodeURIComponent(item.sku)}`);
      }
      const imageUrl = decorationImageUrl(item.image);
      if (imageUrl) embed.setImage(imageUrl);
      return embed;
    });
    await interaction.reply({ embeds, ephemeral: true });
  }
};
