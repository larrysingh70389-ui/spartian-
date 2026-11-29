import { afterEach, describe, expect, it } from 'vitest';
import {
  activateTicket,
  claimTicket,
  getTicket,
  getTicketConfiguration,
  listTicketParticipants,
  openDatabase,
  reserveTicket,
  transitionTicket,
  updateTicketConfiguration,
  updateTicketParticipant
} from '../src/database/index.js';
import { ticketCommand } from '../src/commands/ticket.js';
import { ticketOpeningLine, ticketOptions } from '../src/tickets/handler.js';

describe('persistent ticket configuration and records', () => {
  let database: ReturnType<typeof openDatabase> | undefined;

  afterEach(() => {
    if (database?.open) database.close();
    database = undefined;
  });

  it('migrates to version 9 and persists independent guild configuration', () => {
    database = openDatabase(':memory:');
    expect(database.pragma('user_version', { simple: true })).toBe(9);
    updateTicketConfiguration(database, 'guild-one', {
      staffRoleId: 'staff-role',
      categoryId: 'ticket-category',
      transcriptChannelId: 'ticket-log',
      ownerUserId: 'owner',
      maxOpenPerUser: 2
    });

    expect(getTicketConfiguration(database, 'guild-one')).toEqual({
      guildId: 'guild-one',
      staffRoleId: 'staff-role',
      categoryId: 'ticket-category',
      transcriptChannelId: 'ticket-log',
      ownerUserId: 'owner',
      maxOpenPerUser: 2
    });
    expect(getTicketConfiguration(database, 'guild-two').maxOpenPerUser).toBe(3);
  });

  it('deduplicates opens, enforces limits transactionally, and allows reopening after close', () => {
    database = openDatabase(':memory:');
    updateTicketConfiguration(database, 'guild-one', { maxOpenPerUser: 1 });
    const first = reserveTicket(database, {
      interactionId: 'interaction-one',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'support'
    });

    expect(first.status).toBe('created');
    expect(reserveTicket(database, {
      interactionId: 'interaction-one',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'support'
    }).status).toBe('duplicate');
    expect(reserveTicket(database, {
      interactionId: 'interaction-two',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'report'
    }).status).toBe('limit');

    activateTicket(database, first.ticketId!, 'channel-one');
    expect(getTicket(database, first.ticketId!)?.status).toBe('open');
    expect(transitionTicket(database, first.ticketId!, 'close', 'member-one', 'interaction-close')).toBe(true);
    expect(transitionTicket(database, first.ticketId!, 'close', 'member-one', 'interaction-close-again')).toBe(false);
    expect(transitionTicket(database, first.ticketId!, 'reopen', 'staff', 'interaction-reopen')).toBe(true);
    expect(getTicket(database, first.ticketId!)).toMatchObject({ status: 'open', reopened_at: expect.any(String) });
    expect(transitionTicket(database, first.ticketId!, 'close', 'member-one', 'interaction-close-after-reopen')).toBe(true);
    expect(reserveTicket(database, {
      interactionId: 'interaction-after-close',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'report',
      reportedUserId: 'reported-user',
      reportReason: 'A private report reason'
    }).status).toBe('created');
  });

  it('does not reopen a ticket when doing so would exceed the creator open-ticket limit', () => {
    database = openDatabase(':memory:');
    updateTicketConfiguration(database, 'guild-one', { maxOpenPerUser: 1 });
    const closedTicket = reserveTicket(database, {
      interactionId: 'interaction-closed',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'support'
    });
    activateTicket(database, closedTicket.ticketId!, 'closed-channel');
    expect(transitionTicket(database, closedTicket.ticketId!, 'close', 'member-one', 'interaction-close')).toBe(true);

    const openTicket = reserveTicket(database, {
      interactionId: 'interaction-open',
      guildId: 'guild-one',
      creatorUserId: 'member-one',
      category: 'support'
    });
    activateTicket(database, openTicket.ticketId!, 'open-channel');

    expect(transitionTicket(database, closedTicket.ticketId!, 'reopen', 'staff', 'interaction-reopen')).toBe(false);
    expect(getTicket(database, closedTicket.ticketId!)?.status).toBe('closed');
  });

  it('tracks claims, participants, and event history with prepared persistent records', () => {
    database = openDatabase(':memory:');
    const result = reserveTicket(database, {
      interactionId: 'interaction-open',
      guildId: 'guild',
      creatorUserId: 'creator',
      category: 'invite_rewards_claim'
    });
    activateTicket(database, result.ticketId!, 'ticket-channel');

    expect(claimTicket(database, result.ticketId!, 'staff', 'interaction-claim')).toBe('claimed');
    expect(claimTicket(database, result.ticketId!, 'staff-two', 'interaction-claim-two')).toBe('already_claimed');
    expect(updateTicketParticipant(database, result.ticketId!, 'helper', 'staff', 'add', 'interaction-add')).toBe(true);
    expect(listTicketParticipants(database, result.ticketId!)).toEqual(['creator', 'helper']);
    expect(updateTicketParticipant(database, result.ticketId!, 'helper', 'staff', 'remove', 'interaction-remove')).toBe(true);
    expect(listTicketParticipants(database, result.ticketId!)).toEqual(['creator']);
    expect(getTicket(database, result.ticketId!)).toMatchObject({
      category: 'invite_rewards_claim',
      staff_user_id: 'staff',
      status: 'open'
    });
    const events = database.prepare(
      'SELECT action FROM ticket_events WHERE ticket_id = ? ORDER BY id'
    ).all(result.ticketId!) as Array<{ action: string }>;
    expect(events.map(event => event.action)).toEqual([
      'created',
      'opened',
      'claimed',
      'participant_added',
      'participant_removed'
    ]);
  });
});

describe('ticket panel labels', () => {
  it('uses the requested opening line and six exact choice labels', () => {
    expect(ticketOpeningLine).toBe("Hey! What's your purpose for making this ticket?");
    expect(ticketOptions.map(option => option.label)).toEqual([
      'GW claim',
      'PJ claim',
      'Invite rewards claim',
      'Want to talk to owner',
      'Report someone',
      'Support'
    ]);
  });

  it('registers the ticket command with all required subcommands', () => {
    const ticket = ticketCommand.data.toJSON();
    expect(ticket?.options?.map(option => option.name)).toEqual([
      'setup', 'panel', 'config', 'close', 'claim', 'reopen', 'add', 'remove', 'transcript'
    ]);
  });
});
