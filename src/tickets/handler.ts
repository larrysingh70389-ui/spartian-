import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  type TextChannel
} from 'discord.js';
import {
  activateTicket,
  cancelTicketReservation,
  claimTicket,
  getDatabase,
  getTicket,
  getTicketByChannel,
  getTicketConfiguration,
  listTicketParticipants,
  reserveTicket,
  transitionTicket,
  type TicketCategory,
  type TicketRecord,
  updateTicketParticipant
} from '../database/index.js';

export const ticketOptions: Array<{ label: string; value: TicketCategory }> = [
  { label: 'GW claim', value: 'gw_claim' },
  { label: 'PJ claim', value: 'pj_claim' },
  { label: 'Invite rewards claim', value: 'invite_rewards_claim' },
  { label: 'Want to talk to owner', value: 'owner' },
  { label: 'Report someone', value: 'report' },
  { label: 'Support', value: 'support' }
];

export const ticketOpeningLine = "Hey! What's your purpose for making this ticket?";

const ticketDescriptions: Record<TicketCategory, string> = {
  gw_claim: 'Congratulations on winning a giveaway! Your prize will be delivered by the host soon.',
  pj_claim: 'Thanks for joining the server! Your reward will be processed shortly after verification.',
  invite_rewards_claim: 'Thanks for inviting members to our server!\n\nSTAFF_MENTION will be here shortly to verify your invites.\n\nPlease provide proof of your invites (screenshots or other relevant evidence) so our staff team can review your claim.\n\nPlease wait patiently while your claim is being verified!',
  owner: 'The server owner has been notified and will be here shortly.',
  report: 'A report has been submitted privately to the staff team.',
  support: 'Thanks for contacting support. Please describe what you need help with.'
};

const ticketPermissions = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory
];

export function createTicketPanelComponents(): ActionRowBuilder<StringSelectMenuBuilder>[] {
  return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('spartian:ticket:open')
      .setPlaceholder('Choose a ticket type')
      .addOptions(ticketOptions.map(option => ({
        label: option.label,
        value: option.value
      })))
  )];
}

function createTicketButtons(ticketId: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`spartian:ticket:close:${ticketId}`)
      .setLabel('Close')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`spartian:ticket:claim:${ticketId}`)
      .setLabel('Claim')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`spartian:ticket:reopen:${ticketId}`)
      .setLabel('Reopen')
      .setStyle(ButtonStyle.Success)
  );
}

function isTicketCategory(value: string): value is TicketCategory {
  return ticketOptions.some(option => option.value === value);
}

async function getTicketChannel(interaction: Interaction, ticket: TicketRecord): Promise<TextChannel> {
  if (!interaction.guild || !ticket.channel_id) throw new Error('This ticket channel is unavailable.');
  const channel = await interaction.guild.channels.fetch(ticket.channel_id);
  if (!channel || channel.type !== ChannelType.GuildText) throw new Error('This ticket channel is unavailable.');
  return channel;
}

async function setTicketParticipantsWritable(
  channel: TextChannel,
  ticket: TicketRecord,
  writable: boolean,
  ownerUserId: string | null
): Promise<void> {
  const participants = new Set(listTicketParticipants(getDatabase(), ticket.id));
  if (ticket.category === 'owner' && ownerUserId) participants.add(ownerUserId);
  await Promise.all([...participants].map(userId =>
    channel.permissionOverwrites.edit(userId, { SendMessages: writable })
  ));
}

async function isStaff(guild: Guild, member: GuildMember, staffRoleId: string | null): Promise<boolean> {
  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.id === guild.ownerId) return true;
  return staffRoleId !== null && member.roles.cache.has(staffRoleId);
}

async function getMember(guild: Guild, userId: string): Promise<GuildMember> {
  return guild.members.fetch(userId);
}

async function isTicketActor(
  guild: Guild,
  ticket: TicketRecord,
  userId: string,
  staffRoleId: string | null
): Promise<boolean> {
  if (ticket.creator_user_id === userId || listTicketParticipants(getDatabase(), ticket.id).includes(userId)) {
    return true;
  }
  if (
    ticket.category === 'owner'
    && getTicketConfiguration(getDatabase(), guild.id).ownerUserId === userId
  ) return true;
  return isStaff(guild, await getMember(guild, userId), staffRoleId);
}

async function createTicketChannel(
  guild: Guild,
  ticketId: number,
  creatorUserId: string,
  category: TicketCategory,
  configuration: ReturnType<typeof getTicketConfiguration>
): Promise<TextChannel> {
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error('SPARTIAN needs Manage Channels permission to create private ticket channels.');
  }
  let parentId: string | undefined;
  if (configuration.categoryId) {
    const parent = await guild.channels.fetch(configuration.categoryId);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      throw new Error('The configured ticket category is unavailable. Update it with /ticket config.');
    }
    parentId = parent.id;
  }
  if (category === 'invite_rewards_claim' && !configuration.staffRoleId) {
    throw new Error('Configure a staff role with /ticket config before opening invite reward claims.');
  }
  if (category === 'owner' && !configuration.ownerUserId) {
    throw new Error('Configure the owner user with /ticket config before opening owner tickets.');
  }
  const permissionOverwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: botMember.id,
      allow: [
        ...ticketPermissions,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageChannels
      ]
    },
    { id: creatorUserId, allow: ticketPermissions }
  ];
  if (configuration.staffRoleId) {
    if (configuration.staffRoleId === guild.id) {
      throw new Error('The ticket staff role cannot be @everyone; choose a dedicated staff role with /ticket config.');
    }
    const staffRole = await guild.roles.fetch(configuration.staffRoleId);
    if (!staffRole) throw new Error('The configured ticket staff role no longer exists; update /ticket config.');
    permissionOverwrites.push({ id: staffRole.id, allow: ticketPermissions });
  }
  if (category === 'owner' && configuration.ownerUserId) {
    permissionOverwrites.push({ id: configuration.ownerUserId, allow: ticketPermissions });
  }

  return guild.channels.create({
    name: `ticket-${ticketId}`,
    type: ChannelType.GuildText,
    ...(parentId ? { parent: parentId } : {}),
    permissionOverwrites
  });
}

async function openTicket(
  interaction: Interaction,
  category: TicketCategory,
  report?: { reportedUserId: string; reason: string }
): Promise<void> {
  if (!interaction.isRepliable()) return;
  if (!interaction.guild) {
    await interaction.reply({ content: 'Tickets can only be opened in a server.', ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const database = getDatabase();
  const reservation = reserveTicket(database, {
    interactionId: interaction.id,
    guildId: interaction.guild.id,
    creatorUserId: interaction.user.id,
    category,
    ...(report ? { reportedUserId: report.reportedUserId, reportReason: report.reason } : {})
  });
  if (reservation.status === 'duplicate') {
    await interaction.editReply('This ticket request has already been processed.');
    return;
  }
  if (reservation.status === 'limit') {
    await interaction.editReply(`You already have ${reservation.openCount} open ticket(s), the configured limit.`);
    return;
  }
  const ticketId = reservation.ticketId!;
  try {
    const configuration = getTicketConfiguration(database, interaction.guild.id);
    const channel = await createTicketChannel(
      interaction.guild,
      ticketId,
      interaction.user.id,
      category,
      configuration
    );
    activateTicket(database, ticketId, channel.id);
    await channel.send({
      content: ticketOpeningLine,
      components: [createTicketButtons(ticketId)],
      allowedMentions: { parse: [] }
    });
    const description = category === 'invite_rewards_claim'
      ? ticketDescriptions[category].replace('STAFF_MENTION', `<@&${configuration.staffRoleId}>`)
      : ticketDescriptions[category];
    if (category === 'report' && report) {
      await channel.send({
        content: `${description}\n\nReported user ID: ${report.reportedUserId}\nReason: ${report.reason}`,
        allowedMentions: { parse: [] }
      });
    } else {
      await channel.send({
        content: description,
        allowedMentions: category === 'invite_rewards_claim'
          ? { parse: [], roles: [configuration.staffRoleId!] }
          : { parse: [] }
      });
    }
    if (category === 'owner' && configuration.ownerUserId) {
      await channel.send({
        content: `<@${configuration.ownerUserId}>`,
        allowedMentions: { parse: [], users: [configuration.ownerUserId] }
      });
    }
    await interaction.editReply(`Your ticket is ready: <#${channel.id}>.`);
  } catch (error) {
    cancelTicketReservation(database, ticketId);
    throw error;
  }
}

function createReportModal(): ModalBuilder {
  const reportedUserId = new TextInputBuilder()
    .setCustomId('reported_user_id')
    .setLabel('Reported user ID')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMinLength(17)
    .setMaxLength(20);
  const reason = new TextInputBuilder()
    .setCustomId('reason')
    .setLabel('Reason for report')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMinLength(5)
    .setMaxLength(1000);
  return new ModalBuilder()
    .setCustomId('spartian:ticket:report')
    .setTitle('Submit a private report')
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(reportedUserId),
      new ActionRowBuilder<TextInputBuilder>().addComponents(reason)
    );
}

async function getTranscriptPayload(guild: Guild, ticket: TicketRecord): Promise<{
  content: string;
  attachment: AttachmentBuilder;
}> {
  const channel = await getTicketChannelForGuild(guild, ticket);
  const messages: Message[] = [];
  let before: string | undefined;
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100 || !before) break;
  }
  messages.sort((left, right) => left.createdTimestamp - right.createdTimestamp);
  const configuration = getTicketConfiguration(getDatabase(), guild.id);
  const heading = [
    `Ticket: T-${ticket.id}`,
    `Creator: ${ticket.creator_user_id}`,
    `Category: ${ticket.category}`,
    `Assigned staff: ${ticket.staff_user_id ?? 'Unassigned'}`,
    `Created: ${ticket.created_at}`,
    `Closed: ${ticket.closed_at ?? 'Not closed'}`,
    `Reopened: ${ticket.reopened_at ?? 'Never'}`,
    `Status: ${ticket.status}`,
    ''
  ];
  const body = messages.map(message => {
    const attachments = [...message.attachments.values()].map(item => item.url);
    const content = message.content || (attachments.length ? '[Attachment]' : '[No text content]');
    return `[${message.createdAt.toISOString()}] ${message.author.tag} (${message.author.id}): ${content}`
      + (attachments.length ? `\nAttachments: ${attachments.join(', ')}` : '');
  });
  const transcript = [...heading, ...body].join('\n');
  return {
    content: `Transcript for ticket T-${ticket.id} (${ticket.category}); creator ${ticket.creator_user_id}; assigned staff ${ticket.staff_user_id ?? 'unassigned'}.`,
    attachment: new AttachmentBuilder(Buffer.from(transcript, 'utf8'), {
      name: `ticket-T-${ticket.id}-transcript.txt`
    })
  };
}

async function getTicketChannelForGuild(guild: Guild, ticket: TicketRecord): Promise<TextChannel> {
  if (!ticket.channel_id) throw new Error('This ticket does not have a channel.');
  const channel = await guild.channels.fetch(ticket.channel_id);
  if (!channel || channel.type !== ChannelType.GuildText) throw new Error('This ticket channel is unavailable.');
  return channel;
}

export async function deliverTicketTranscript(guild: Guild, ticket: TicketRecord): Promise<void> {
  const configuration = getTicketConfiguration(getDatabase(), guild.id);
  if (!configuration.transcriptChannelId) {
    throw new Error('Configure a transcript log channel with /ticket config before requesting a transcript.');
  }
  const logChannel = await guild.channels.fetch(configuration.transcriptChannelId);
  if (!logChannel || (logChannel.type !== ChannelType.GuildText && logChannel.type !== ChannelType.GuildAnnouncement)) {
    throw new Error('The configured transcript log channel is unavailable; update /ticket config.');
  }
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  const permissions = logChannel.permissionsFor(botMember);
  if (!permissions?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.AttachFiles
  ])) {
    throw new Error('SPARTIAN needs View Channel, Send Messages, and Attach Files in the transcript log channel.');
  }
  const payload = await getTranscriptPayload(guild, ticket);
  await logChannel.send({
    content: payload.content,
    files: [payload.attachment],
    allowedMentions: { parse: [] }
  });
}

async function handleButton(interaction: ButtonInteraction, action: string, ticketId: number): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Tickets can only be managed in a server.', ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const database = getDatabase();
  const ticket = getTicket(database, ticketId);
  if (!ticket || ticket.guild_id !== interaction.guild.id || ticket.channel_id !== interaction.channelId) {
    await interaction.editReply('This ticket control is no longer valid.');
    return;
  }
  const configuration = getTicketConfiguration(database, interaction.guild.id);
  const member = await getMember(interaction.guild, interaction.user.id);
  const staff = await isStaff(interaction.guild, member, configuration.staffRoleId);

  if (action === 'claim') {
    if (!staff) {
      await interaction.editReply('Only configured ticket staff can claim tickets.');
      return;
    }
    const result = claimTicket(database, ticket.id, interaction.user.id, interaction.id);
    await interaction.editReply({
      content: result === 'claimed'
        ? `Ticket T-${ticket.id} has been claimed by <@${interaction.user.id}>.`
        : result === 'already_claimed'
          ? 'This ticket has already been claimed.'
          : 'This ticket is no longer open.',
      allowedMentions: { parse: [] }
    });
    return;
  }

  if (action === 'close' || action === 'reopen') {
    if (action === 'close' && ticket.status !== 'open') {
      await interaction.editReply('This ticket is not open.');
      return;
    }
    if (action === 'reopen' && ticket.status !== 'closed') {
      await interaction.editReply('This ticket is not closed.');
      return;
    }
    if (action === 'reopen' && !staff) {
      await interaction.editReply('Only configured ticket staff can reopen tickets.');
      return;
    }
    if (action === 'close' && !await isTicketActor(interaction.guild, ticket, interaction.user.id, configuration.staffRoleId)) {
      await interaction.editReply('Only ticket participants or configured staff can close this ticket.');
      return;
    }
    const nextStatus = action === 'close' ? 'closed' : 'open';
    const channel = await getTicketChannel(interaction, ticket);
    await setTicketParticipantsWritable(channel, ticket, action === 'reopen', configuration.ownerUserId);
    const updated = transitionTicket(database, ticket.id, action, interaction.user.id, interaction.id);
    if (!updated) {
      const current = getTicket(database, ticket.id);
      if (current) {
        await setTicketParticipantsWritable(
          channel,
          current,
          current.status === 'open',
          configuration.ownerUserId
        );
      }
      await interaction.editReply('This ticket has already changed state or reopening would exceed the creator\'s configured open-ticket limit.');
      return;
    }
    await channel.send({
      content: action === 'close'
        ? `Ticket closed by ${interaction.user.tag}.`
        : `Ticket reopened by ${interaction.user.tag}.`,
      allowedMentions: { parse: [] }
    });
    await interaction.editReply(`Ticket T-${ticket.id} is now ${nextStatus}.`);
    if (action === 'close') {
      if (!configuration.transcriptChannelId) {
        await interaction.followUp({
          content: 'The ticket is closed, but no transcript log channel is configured. Set one with /ticket config.',
          ephemeral: true
        });
      } else {
        try {
          await deliverTicketTranscript(interaction.guild, getTicket(database, ticket.id)!);
        } catch (error) {
          await interaction.followUp({
            content: `The ticket is closed, but transcript delivery failed: ${error instanceof Error ? error.message : String(error)}`,
            ephemeral: true
          });
        }
      }
    }
    return;
  }
}

export async function executeTicketAction(
  interaction: ChatInputCommandInteraction,
  action: 'close' | 'reopen' | 'claim' | 'add' | 'remove' | 'transcript',
  targetUserId?: string
): Promise<void> {
  if (!interaction.guild || !interaction.channelId) {
    await interaction.reply({ content: 'This action must be used inside a server ticket.', ephemeral: true });
    return;
  }
  const database = getDatabase();
  const ticket = getTicketByChannel(database, interaction.guild.id, interaction.channelId);
  if (!ticket || ticket.status === 'provisioning') {
    await interaction.reply({ content: 'This command must be used inside an active ticket channel.', ephemeral: true });
    return;
  }
  const configuration = getTicketConfiguration(database, interaction.guild.id);
  const member = await getMember(interaction.guild, interaction.user.id);
  const staff = await isStaff(interaction.guild, member, configuration.staffRoleId);
  const participant = ticket.creator_user_id === interaction.user.id
    || listTicketParticipants(database, ticket.id).includes(interaction.user.id)
    || (ticket.category === 'owner' && configuration.ownerUserId === interaction.user.id);

  if (action === 'claim' && !staff) {
    await interaction.reply({ content: 'Only configured ticket staff can claim tickets.', ephemeral: true });
    return;
  }
  if (action === 'reopen' && !staff) {
    await interaction.reply({ content: 'Only configured ticket staff can reopen tickets.', ephemeral: true });
    return;
  }
  if (action === 'close' && !staff && !participant) {
    await interaction.reply({ content: 'Only ticket participants or configured staff can close this ticket.', ephemeral: true });
    return;
  }
  if (action === 'add' || action === 'remove') {
    if (!staff) {
      await interaction.reply({ content: 'Only configured ticket staff can change ticket participants.', ephemeral: true });
      return;
    }
    if (!targetUserId) throw new Error('A participant must be selected.');
    if (action === 'remove' && ticket.creator_user_id === targetUserId) {
      await interaction.reply({ content: 'The ticket creator cannot be removed.', ephemeral: true });
      return;
    }
    const channel = await getTicketChannel(interaction, ticket);
    if (action === 'add') {
      await channel.permissionOverwrites.edit(targetUserId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      });
    } else {
      await channel.permissionOverwrites.delete(targetUserId);
    }
    const updated = updateTicketParticipant(database, ticket.id, targetUserId, interaction.user.id, action, interaction.id);
    await interaction.reply({
      content: updated
        ? `${action === 'add' ? 'Added' : 'Removed'} <@${targetUserId}> ${action === 'add' ? 'to' : 'from'} this ticket.`
        : `That user is not a ticket participant or this interaction was already processed.`,
      ephemeral: true,
      allowedMentions: { parse: [] }
    });
    return;
  }
  if (action === 'transcript') {
    if (!staff && !participant) {
      await interaction.reply({ content: 'Only ticket participants or configured staff can request transcripts.', ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    await deliverTicketTranscript(interaction.guild, ticket);
    await interaction.editReply('Transcript attached and delivered to the configured transcript log channel.');
    return;
  }
  if (action === 'claim') {
    const result = claimTicket(database, ticket.id, interaction.user.id, interaction.id);
    await interaction.reply({
      content: result === 'claimed'
        ? `Ticket T-${ticket.id} has been claimed.`
        : result === 'already_claimed' ? 'This ticket has already been claimed.' : 'This ticket is no longer open.',
      ephemeral: true,
      allowedMentions: { parse: [] }
    });
    return;
  }
  if (action === 'close' || action === 'reopen') {
    if (action === 'close' && ticket.status !== 'open') {
      await interaction.reply({ content: 'This ticket is not open.', ephemeral: true });
      return;
    }
    if (action === 'reopen' && ticket.status !== 'closed') {
      await interaction.reply({ content: 'This ticket is not closed.', ephemeral: true });
      return;
    }
    const channel = await getTicketChannel(interaction, ticket);
    await setTicketParticipantsWritable(channel, ticket, action === 'reopen', configuration.ownerUserId);
    if (!transitionTicket(database, ticket.id, action, interaction.user.id, interaction.id)) {
      const current = getTicket(database, ticket.id);
      if (current) {
        await setTicketParticipantsWritable(
          channel,
          current,
          current.status === 'open',
          configuration.ownerUserId
        );
      }
      await interaction.reply({
        content: 'This ticket has already changed state or reopening would exceed the creator\'s configured open-ticket limit.',
        ephemeral: true
      });
      return;
    }
    await channel.send({
      content: `Ticket ${action}d by ${interaction.user.tag}.`,
      allowedMentions: { parse: [] }
    });
    await interaction.reply({ content: `Ticket T-${ticket.id} is now ${action === 'close' ? 'closed' : 'open'}.`, ephemeral: true });
    if (action === 'close') {
      if (!configuration.transcriptChannelId) {
        await interaction.followUp({
          content: 'The ticket is closed, but no transcript log channel is configured. Set one with /ticket config.',
          ephemeral: true
        });
      } else {
        try {
          await deliverTicketTranscript(interaction.guild, getTicket(database, ticket.id)!);
        } catch (error) {
          await interaction.followUp({
            content: `The ticket is closed, but transcript delivery failed: ${error instanceof Error ? error.message : String(error)}`,
            ephemeral: true
          });
        }
      }
    }
  }
}

export async function handleTicketInteraction(interaction: Interaction): Promise<boolean> {
  if (interaction.isStringSelectMenu() && interaction.customId === 'spartian:ticket:open') {
    const category = interaction.values[0];
    if (!category || !isTicketCategory(category)) {
      await interaction.reply({ content: 'Choose a valid ticket category.', ephemeral: true });
    } else if (category === 'report') {
      await interaction.showModal(createReportModal());
    } else {
      await openTicket(interaction, category);
    }
    return true;
  }
  if (interaction.isModalSubmit() && interaction.customId === 'spartian:ticket:report') {
    const reportedUserId = interaction.fields.getTextInputValue('reported_user_id').trim();
    const reason = interaction.fields.getTextInputValue('reason').trim();
    if (!/^\d{17,20}$/.test(reportedUserId) || reason.length < 5) {
      await interaction.reply({ content: 'Enter a valid Discord user ID and a report reason of at least five characters.', ephemeral: true });
      return true;
    }
    await openTicket(interaction, 'report', { reportedUserId, reason });
    return true;
  }
  if (interaction.isButton()) {
    const match = interaction.customId.match(/^spartian:ticket:(close|claim|reopen):(\d+)$/);
    if (!match) return false;
    await handleButton(interaction, match[1]!, Number(match[2]));
    return true;
  }
  return false;
}

