import type { Db } from '../../db/database.js';

export interface Giveaway {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string | null;
  hostId: string;
  prize: string;
  winnerCount: number;
  endsAt: number;
  ended: boolean;
  winners: string[];
}

interface GiveawayRow {
  id: number;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  host_id: string;
  prize: string;
  winner_count: number;
  ends_at: number;
  ended: number;
  winners: string;
}

const toGiveaway = (row: GiveawayRow): Giveaway => ({
  id: row.id,
  guildId: row.guild_id,
  channelId: row.channel_id,
  messageId: row.message_id,
  hostId: row.host_id,
  prize: row.prize,
  winnerCount: row.winner_count,
  endsAt: row.ends_at,
  ended: row.ended === 1,
  winners: JSON.parse(row.winners) as string[],
});

export class GiveawayRepository {
  constructor(private readonly db: Db) {}

  create(input: Pick<Giveaway, 'guildId' | 'channelId' | 'hostId' | 'prize' | 'winnerCount' | 'endsAt'>): Giveaway {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO giveaways (guild_id, channel_id, host_id, prize, winner_count, ends_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(input.guildId, input.channelId, input.hostId, input.prize, input.winnerCount, input.endsAt);
    return this.get(Number(lastInsertRowid)) as Giveaway;
  }

  attachMessage(id: number, messageId: string): void {
    this.db.prepare('UPDATE giveaways SET message_id = ? WHERE id = ?').run(messageId, id);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM giveaways WHERE id = ?').run(id);
  }

  get(id: number): Giveaway | null {
    const row = this.db.prepare('SELECT * FROM giveaways WHERE id = ?').get(id) as GiveawayRow | undefined;
    return row ? toGiveaway(row) : null;
  }

  getByMessage(guildId: string, messageId: string): Giveaway | null {
    const row = this.db.prepare('SELECT * FROM giveaways WHERE guild_id = ? AND message_id = ?').get(guildId, messageId) as
      | GiveawayRow
      | undefined;
    return row ? toGiveaway(row) : null;
  }

  active(guildId: string): Giveaway[] {
    return (this.db.prepare('SELECT * FROM giveaways WHERE guild_id = ? AND ended = 0 ORDER BY ends_at').all(guildId) as GiveawayRow[]).map(
      toGiveaway,
    );
  }

  due(now = Date.now()): Giveaway[] {
    return (this.db.prepare('SELECT * FROM giveaways WHERE ended = 0 AND ends_at <= ?').all(now) as GiveawayRow[]).map(toGiveaway);
  }

  toggleEntry(id: number, userId: string): 'joined' | 'left' {
    const removed = this.db.prepare('DELETE FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?').run(id, userId).changes;
    if (removed) return 'left';
    this.db.prepare('INSERT INTO giveaway_entries (giveaway_id, user_id) VALUES (?, ?)').run(id, userId);
    return 'joined';
  }

  entries(id: number): string[] {
    return (this.db.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ?').all(id) as { user_id: string }[]).map(
      (r) => r.user_id,
    );
  }

  countEntries(id: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS total FROM giveaway_entries WHERE giveaway_id = ?').get(id) as { total: number }).total;
  }

  finish(id: number, winners: string[]): boolean {
    return (
      this.db.prepare('UPDATE giveaways SET ended = 1, winners = ? WHERE id = ? AND ended = 0').run(JSON.stringify(winners), id).changes > 0
    );
  }

  setWinners(id: number, winners: string[]): void {
    this.db.prepare('UPDATE giveaways SET winners = ? WHERE id = ?').run(JSON.stringify(winners), id);
  }
}
