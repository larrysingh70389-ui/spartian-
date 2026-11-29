import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder
} from 'discord.js';
import type { SpartianCommand } from './types.js';

const categories = ['general', 'moderation', 'utilities', 'administration'] as const;
export type HelpCategory = typeof categories[number];

const categoryDetails: Record<HelpCategory, { title: string; implemented: string; planned: string }> = {
  general: {
    title: 'General',
    implemented: '`/help` — Browse command categories.\n`/ping` — Check gateway and API response latency.',
    planned: 'No additional general commands are currently planned.'
  },
  moderation: {
    title: 'Moderation',
    implemented: '`/ban` and `/kick` — Owner-only actions.\n`/unban`, `/timeout`, `/untimeout`, `/softban` — Manage server access.\n`/warn`, `/warnings`, `/unwarn` — Manage persistent warnings.\n`/clear`, `/purge` — Remove recent messages.\n`/nickname`, `/lock`, `/unlock`, `/slowmode` — Manage members and channels.\n`/modlogs`, `/modstats`, `/case` — Review moderation history.',
    planned: 'No additional moderation commands are currently planned.'
  },
  utilities: {
    title: 'Utilities',
    implemented: '`/say` — Send a plain message as SPARTIAN (owner only).',
    planned: 'No additional utility commands are currently planned.'
  },
  administration: {
    title: 'Administration',
    implemented: '`/automod` — Configure spam, links, words, caps, mentions, exemptions, punishments, and action logging. Requires Manage Server and the bot’s Message Content Intent.\n`/welcome` and `/goodbye` — Configure join and leave messages, templates, embeds, and images.\n`/autorole` — Assign configured roles to new members.\n`/reactionrole` — Bind message reactions to roles.\n`/logging` — Configure categorized server event logs for members, messages, roles, channels, moderation, and voice.\n`/ticket` — Create and manage private tickets, participants, claims, and transcripts.\n`/suggest` and `/suggestion` — Submit, vote on, approve/reject, and track server suggestions.\n`/giveaway start|end|reroll|list|config` — Run free-entry giveaways with persistent buttons and automatic winner selection. Requires Manage Server.',
    planned: 'No additional administration commands are currently planned.'
  }
};

function isHelpCategory(value: string): value is HelpCategory {
  return categories.includes(value as HelpCategory);
}

export function createHelpComponents() {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('spartian:help:general').setLabel('General').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('spartian:help:moderation').setLabel('Moderation').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('spartian:help:utilities').setLabel('Utilities').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('spartian:help:administration').setLabel('Administration').setStyle(ButtonStyle.Secondary)
    )
  ];
}

export function createHelpEmbed(category: string): EmbedBuilder {
  const selected = isHelpCategory(category) ? category : 'general';
  const details = categoryDetails[selected];
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`SPARTIAN • ${details.title}`)
    .setDescription('Command availability is listed below. Planned items are not available yet.')
    .addFields(
      { name: 'Implemented', value: details.implemented },
      { name: 'Planned', value: details.planned }
    )
    .setFooter({ text: 'SPARTIAN • Help' });
}

export const helpCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Browse SPARTIAN commands by category.'),
  async execute(interaction) {
    await interaction.reply({
      embeds: [createHelpEmbed('general')],
      components: createHelpComponents(),
      ephemeral: true
    });
  }
};
