import type { Db } from '../../db/database.js';

export const TICKET_STATUSES = ['open', 'claimed', 'closed', 'deleted'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type TicketAction = 'claim' | 'unclaim' | 'close' | 'reopen' | 'delete';

const TRANSITIONS: Record<TicketStatus, Partial<Record<TicketAction, TicketStatus>>> = {
  open: { claim: 'claimed', close: 'closed' },
  claimed: { unclaim: 'open', close: 'closed' },
  closed: { reopen: 'open', delete: 'deleted' },
  deleted: {},
};

export const ACTIVE_STATUSES: readonly TicketStatus[] = ['open', 'claimed'];

export class InvalidTicketTransition extends Error {
  constructor(
    public readonly from: TicketStatus,
    public readonly action: TicketAction,
  ) {
    super(`Cannot ${action} a ticket that is ${from}.`);
    this.name = 'InvalidTicketTransition';
  }
}

export function canTransition(from: TicketStatus, action: TicketAction): boolean {
  return TRANSITIONS[from][action] !== undefined;
}

export function nextStatus(from: TicketStatus, action: TicketAction): TicketStatus {
  const to = TRANSITIONS[from][action];
  if (!to) throw new InvalidTicketTransition(from, action);
  return to;
}

export interface Ticket {
  id: number;
  guildId: string;
  channelId: string | null;
  ownerId: string;
  subject: string | null;
  status: TicketStatus;
  createdAt: number;
  closedAt: number | null;
  closedBy: string | null;
}

interface TicketRow {
  id: number;
  guild_id: string;
  channel_id: string | null;
  owner_id: string;
  subject: string | null;
  status: TicketStatus;
  created_at: number;
  closed_at: number | null;
  closed_by: string | null;
}

const toTicket = (row: TicketRow): Ticket => ({
  id: row.id,
  guildId: row.guild_id,
  channelId: row.channel_id,
  ownerId: row.owner_id,
  subject: row.subject,
  status: row.status,
  createdAt: row.created_at,
  closedAt: row.closed_at,
  closedBy: row.closed_by,
});

export class TicketRepository {
  constructor(private readonly db: Db) {}

  countActive(guildId: string, ownerId: string): number {
    const placeholders = ACTIVE_STATUSES.map(() => '?').join(', ');
    const row = this.db
      .prepare(`SELECT COUNT(*) AS total FROM tickets WHERE guild_id = ? AND owner_id = ? AND status IN (${placeholders})`)
      .get(guildId, ownerId, ...ACTIVE_STATUSES) as { total: number };
    return row.total;
  }

  openIfAllowed(guildId: string, ownerId: string, subject: string | null, maxActive: number, now = Date.now()): Ticket | null {
    return this.db.transaction(() => {
      if (this.countActive(guildId, ownerId) >= maxActive) return null;
      const { lastInsertRowid } = this.db
        .prepare(`INSERT INTO tickets (guild_id, owner_id, subject, status, created_at) VALUES (?, ?, ?, 'open', ?)`)
        .run(guildId, ownerId, subject, now);
      return this.getById(Number(lastInsertRowid));
    })();
  }

  attachChannel(id: number, channelId: string): void {
    this.db.prepare('UPDATE tickets SET channel_id = ? WHERE id = ?').run(channelId, id);
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
  }

  getById(id: number): Ticket | null {
    const row = this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) as TicketRow | undefined;
    return row ? toTicket(row) : null;
  }

  getByChannel(channelId: string): Ticket | null {
    const row = this.db.prepare('SELECT * FROM tickets WHERE channel_id = ?').get(channelId) as TicketRow | undefined;
    return row ? toTicket(row) : null;
  }

  apply(ticket: Ticket, action: TicketAction, actorId: string, now = Date.now()): Ticket {
    const status = nextStatus(ticket.status, action);
    const closing = status === 'closed';
    const reopening = action === 'reopen';
    const { changes } = this.db
      .prepare(
        `UPDATE tickets SET status = ?,
           closed_at = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE closed_at END,
           closed_by = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE closed_by END
         WHERE id = ? AND status = ?`,
      )
      .run(status, closing ? 1 : 0, now, reopening ? 1 : 0, closing ? 1 : 0, actorId, reopening ? 1 : 0, ticket.id, ticket.status);
    const updated = changes ? this.getById(ticket.id) : null;
    if (!updated) throw new InvalidTicketTransition(ticket.status, action);
    return updated;
  }
}
