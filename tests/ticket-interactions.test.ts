import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelType, PermissionFlagsBits, type Interaction } from 'discord.js';
import {
  closeDatabase,
  getTicketByChannel,
  initializeDatabase,
  updateTicketConfiguration
} from '../src/database/index.js';
import {
  createTicketPanelComponents,
  handleTicketInteraction,
  ticketOptions,
  ticketOpeningLine
} from '../src/tickets/handler.js';
import type { TicketCategory } from '../src/database/index.js';

const expectedResponses: Array<{ category: TicketCategory; content: string }> = [
  {
    category: 'gw_claim',
    content: 'Congratulations on winning a giveaway! Your prize will be delivered by the host soon.'
  },
  {
    category: 'pj_claim',
    content: 'Thanks for joining the server! Your reward will be processed shortly after verification.'
  },
  {
    category: 'invite_rewards_claim',
    content: 'Thanks for inviting members to our server!\n\n<@&staff-role> will be here shortly to verify your invites.\n\nPlease provide proof of your invites (screenshots or other relevant evidence) so our staff team can review your claim.\n\nPlease wait patiently while your claim is being verified!'
  },
  {
    category: 'owner',
    content: 'The server owner has been notified and will be here shortly.'
  },
  {
    category: 'report',
    content: 'A report has been submitted privately to the staff team.\n\nReported user ID: 12345678901234567\nReason: This is a valid test report.'
  },
  {
    category: 'support',
    content: 'Thanks for contacting support. Please describe what you need help with.'
  }
];

describe('ticket category interactions', () => {
  let database: ReturnType<typeof initializeDatabase> | undefined;

  afterEach(() => {
    if (database?.open) closeDatabase(database);
    database = undefined;
  });

  it('uses the persistent ticket custom ID and all six category values', () => {
    const menu = createTicketPanelComponents()[0]!.components[0]!.toJSON();

    expect(menu.custom_id).toBe('spartian:ticket:open');
    expect(menu.options.map(option => option.value)).toEqual(ticketOptions.map(option => option.value));
  });

  it.each(expectedResponses)('opens a $category ticket with its category response', async ({ category, content }) => {
    database = initializeDatabase(':memory:');
    updateTicketConfiguration(database, 'guild-test', {
      staffRoleId: 'staff-role',
      ownerUserId: 'owner-user',
      maxOpenPerUser: 10
    });

    const ticketChannels: Array<{ id: string; send: ReturnType<typeof vi.fn> }> = [];
    const channelCreateOptions: unknown[] = [];
    const guild = {
      id: 'guild-test',
      ownerId: 'guild-owner',
      members: {
        me: {
          id: 'bot-user',
          permissions: { has: vi.fn().mockReturnValue(true) }
        },
        fetchMe: vi.fn()
      },
      channels: {
        fetch: vi.fn().mockResolvedValue(null),
        create: vi.fn(async (options: unknown) => {
          channelCreateOptions.push(options);
          const channel = {
            id: `ticket-channel-${ticketChannels.length + 1}`,
            send: vi.fn().mockResolvedValue(undefined)
          };
          ticketChannels.push(channel);
          return channel;
        })
      },
      roles: { fetch: vi.fn(async (id: string) => ({ id })) }
    };
    const user = { id: 'creator-user', tag: 'Creator#0001' };
    const createInteraction = (id: string) => ({
      id,
      guild,
      user,
      channelId: 'panel-channel',
      isRepliable: () => true,
      isStringSelectMenu: () => false,
      isModalSubmit: () => false,
      isButton: () => false,
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      reply: vi.fn().mockResolvedValue(undefined),
      showModal: vi.fn().mockResolvedValue(undefined)
    });
    const selectInteraction = {
      ...createInteraction(`select-${category}`),
      customId: 'spartian:ticket:open',
      values: [category],
      isStringSelectMenu: () => true
    };

    if (category === 'report') {
      await handleTicketInteraction(selectInteraction as unknown as Interaction);
      expect(selectInteraction.showModal).toHaveBeenCalledOnce();
    } else {
      await handleTicketInteraction(selectInteraction as unknown as Interaction);
    }

    const interaction = category === 'report'
      ? {
          ...createInteraction('submit-report'),
          customId: 'spartian:ticket:report',
          fields: {
            getTextInputValue: (field: string) => field === 'reported_user_id'
              ? '12345678901234567'
              : 'This is a valid test report.'
          },
          isModalSubmit: () => true
        }
      : selectInteraction;

    if (category === 'report') {
      await handleTicketInteraction(interaction as unknown as Interaction);
    }

    expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    expect(interaction.deferReply.mock.invocationCallOrder[0])
      .toBeLessThan(guild.channels.create.mock.invocationCallOrder[0]!);
    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.editReply).toHaveBeenCalledWith('Your ticket is ready: <#ticket-channel-1>.');

    const ticketChannel = ticketChannels[0]!;
    expect(ticketChannel.send).toHaveBeenNthCalledWith(1, {
      content: ticketOpeningLine,
      components: expect.any(Array),
      allowedMentions: { parse: [] }
    });
    expect(ticketChannel.send).toHaveBeenNthCalledWith(2, {
      content,
      allowedMentions: category === 'invite_rewards_claim'
        ? { parse: [], roles: ['staff-role'] }
        : { parse: [] }
    });

    expect(channelCreateOptions[0]).toEqual(expect.objectContaining({
      type: ChannelType.GuildText,
      permissionOverwrites: expect.arrayContaining([
        { id: 'guild-test', deny: [PermissionFlagsBits.ViewChannel] },
        { id: 'creator-user', allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ] },
        { id: 'staff-role', allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ] }
      ])
    }));

    expect(getTicketByChannel(database, 'guild-test', 'ticket-channel-1')).toMatchObject({
      category,
      creator_user_id: 'creator-user',
      status: 'open'
    });
  });
});
