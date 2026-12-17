import { describe, expect, it } from 'vitest';
import { canTransition, InvalidTicketTransition, nextStatus, TicketRepository } from '../src/modules/tickets/state.js';
import { renderTranscript } from '../src/modules/tickets/transcript.js';
import { GUILD_ID, memoryDb, OTHER_ID, USER_ID } from './helpers.js';

describe('ticket state machine', () => {
  it('follows the happy path', () => {
    let status = nextStatus('open', 'claim');
    expect(status).toBe('claimed');
    status = nextStatus(status, 'close');
    expect(status).toBe('closed');
    expect(nextStatus(status, 'reopen')).toBe('open');
    expect(nextStatus(status, 'delete')).toBe('deleted');
  });

  it.each([
    ['open', 'reopen'],
    ['open', 'delete'],
    ['open', 'unclaim'],
    ['claimed', 'claim'],
    ['closed', 'close'],
    ['deleted', 'reopen'],
  ] as const)('refuses %s -> %s', (from, action) => {
    expect(canTransition(from, action)).toBe(false);
    expect(() => nextStatus(from, action)).toThrow(InvalidTicketTransition);
  });
});

describe('TicketRepository', () => {
  it('enforces the per-user open ticket limit', () => {
    const repo = new TicketRepository(memoryDb());
    const first = repo.openIfAllowed(GUILD_ID, USER_ID, 'help', 1);
    expect(first).toMatchObject({ status: 'open', ownerId: USER_ID, subject: 'help' });
    expect(repo.openIfAllowed(GUILD_ID, USER_ID, 'again', 1)).toBeNull();
    expect(repo.openIfAllowed(GUILD_ID, OTHER_ID, 'other user', 1)).not.toBeNull();
  });

  it('frees a slot once the ticket is closed', () => {
    const repo = new TicketRepository(memoryDb());
    const ticket = repo.openIfAllowed(GUILD_ID, USER_ID, null, 1)!;
    repo.attachChannel(ticket.id, 'chan-1');
    const closed = repo.apply(repo.getByChannel('chan-1')!, 'close', OTHER_ID, 5_000);
    expect(closed).toMatchObject({ status: 'closed', closedBy: OTHER_ID, closedAt: 5_000 });
    expect(repo.countActive(GUILD_ID, USER_ID)).toBe(0);
    expect(repo.openIfAllowed(GUILD_ID, USER_ID, null, 1)).not.toBeNull();
  });

  it('clears closing metadata on reopen', () => {
    const repo = new TicketRepository(memoryDb());
    const ticket = repo.openIfAllowed(GUILD_ID, USER_ID, null, 2)!;
    const closed = repo.apply(ticket, 'close', OTHER_ID);
    const reopened = repo.apply(closed, 'reopen', OTHER_ID);
    expect(reopened).toMatchObject({ status: 'open', closedAt: null, closedBy: null });
  });

  it('rejects stale transitions (optimistic concurrency)', () => {
    const repo = new TicketRepository(memoryDb());
    const ticket = repo.openIfAllowed(GUILD_ID, USER_ID, null, 1)!;
    repo.apply(ticket, 'claim', OTHER_ID);
    expect(() => repo.apply(ticket, 'claim', OTHER_ID)).toThrow(InvalidTicketTransition);
  });
});

describe('renderTranscript', () => {
  it('renders a chronological plain-text log with attachments', () => {
    const text = renderTranscript(
      {
        ticketId: 7,
        guildName: 'Guild',
        channelName: 'ticket-0007',
        ownerTag: 'alice',
        subject: 'Refund',
        closedBy: 'mod',
        generatedAt: Date.UTC(2026, 0, 1),
      },
      [
        { authorTag: 'mod', authorId: '2', content: 'Second', createdAt: Date.UTC(2026, 0, 1, 10, 5), attachments: [], embedCount: 1 },
        {
          authorTag: 'alice',
          authorId: '1',
          content: 'First\nline two',
          createdAt: Date.UTC(2026, 0, 1, 10, 0),
          attachments: ['https://cdn.example/file.png'],
          embedCount: 0,
        },
      ],
    );
    expect(text).toContain('Ticket #7 — Guild / #ticket-0007');
    expect(text).toContain('Messages: 2');
    expect(text.indexOf('First')).toBeLessThan(text.indexOf('Second'));
    expect(text).toContain('  line two');
    expect(text).toContain('[attachment] https://cdn.example/file.png');
    expect(text).toContain('[1 embed(s)]');
  });
});
