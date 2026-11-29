import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Interaction
} from 'discord.js';
import {
  castSuggestionVote,
  getDatabase,
  getSuggestion,
  getSuggestionByMessage,
  getSuggestionVoteCounts,
  type SuggestionRecord
} from '../database/index.js';

const buttonPrefix = 'spartian:suggest:';

export function createSuggestionEmbed(
  suggestion: SuggestionRecord,
  votes = { up: 0, down: 0 }
): EmbedBuilder {
  const colors = {
    pending: 0x5865f2,
    approved: 0x57f287,
    rejected: 0xed4245,
    unposted: 0x747f8d
  };
  const embed = new EmbedBuilder()
    .setColor(colors[suggestion.status])
    .setTitle(`Suggestion #${suggestion.id}`)
    .setDescription(suggestion.content)
    .addFields(
      { name: 'Status', value: suggestion.status[0]!.toUpperCase() + suggestion.status.slice(1), inline: true },
      { name: 'Votes', value: `👍 ${votes.up}  ·  👎 ${votes.down}`, inline: true }
    )
    .setTimestamp(new Date(suggestion.created_at));

  if (suggestion.anonymous) {
    embed.addFields({ name: 'Submitted by', value: 'Anonymous', inline: true });
  } else {
    embed.addFields({
      name: 'Submitted by',
      value: `<@${suggestion.author_user_id}>`,
      inline: true
    });
  }
  if (suggestion.status === 'approved' || suggestion.status === 'rejected') {
    embed.addFields(
      { name: 'Reviewed by', value: `<@${suggestion.moderator_user_id}>`, inline: true },
      { name: 'Decision reason', value: suggestion.decision_reason || 'No reason provided', inline: false }
    );
  }
  return embed;
}

export function createSuggestionVoteComponents(
  suggestionId: number,
  votes: { up: number; down: number }
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${buttonPrefix}${suggestionId}:up`)
      .setLabel(`Upvote (${votes.up})`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${buttonPrefix}${suggestionId}:down`)
      .setLabel(`Downvote (${votes.down})`)
      .setStyle(ButtonStyle.Danger)
  );
  return [row];
}

export async function handleSuggestionInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() || !interaction.customId.startsWith(buttonPrefix)) return false;
  await handleVote(interaction);
  return true;
}

async function handleVote(interaction: ButtonInteraction): Promise<void> {
  const match = /^spartian:suggest:(\d+):(up|down)$/.exec(interaction.customId);
  if (!match || !interaction.guildId) {
    await interaction.reply({ content: 'This suggestion button is invalid or no longer available.', ephemeral: true });
    return;
  }

  const suggestionId = Number(match[1]);
  const suggestion = getSuggestionByMessage(
    getDatabase(),
    interaction.guildId,
    interaction.channelId,
    interaction.message.id
  );
  if (!suggestion || suggestion.id !== suggestionId) {
    await interaction.reply({ content: 'This suggestion post is no longer linked to an active record.', ephemeral: true });
    return;
  }

  const result = castSuggestionVote(getDatabase(), suggestionId, interaction.user.id, match[2] as 'up' | 'down');
  if (result === 'missing') {
    await interaction.reply({ content: 'This suggestion is no longer available.', ephemeral: true });
    return;
  }
  if (result === 'closed') {
    await interaction.reply({ content: 'Voting is closed for this suggestion.', ephemeral: true });
    return;
  }
  if (result === 'unchanged') {
    await interaction.reply({ content: 'Your vote is already recorded.', ephemeral: true });
    return;
  }

  const updated = getSuggestion(getDatabase(), suggestionId);
  if (!updated) {
    await interaction.reply({ content: 'This suggestion is no longer available.', ephemeral: true });
    return;
  }
  const votes = getSuggestionVoteCounts(getDatabase(), suggestionId);
  await interaction.update({
    embeds: [createSuggestionEmbed(updated, votes)],
    components: createSuggestionVoteComponents(suggestionId, votes),
    allowedMentions: { parse: [] }
  });
}
