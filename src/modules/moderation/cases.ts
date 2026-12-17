import type { Db } from '../../db/database.js';

export const CASE_ACTIONS = ['ban', 'unban', 'kick', 'timeout', 'untimeout', 'warn', 'automod'] as const;
export type CaseAction = (typeof CASE_ACTIONS)[number];

export interface ModCase {
  id: number;
  guildId: string;
  userId: string;
  moderatorId: string;
  action: CaseAction;
  reason: string | null;
  durationMs: number | null;
  active: boolean;
  createdAt: number;
}

interface CaseRow {
  id: number;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  action: CaseAction;
  reason: string | null;
  duration_ms: number | null;
  active: number;
  created_at: number;
}

const toCase = (row: CaseRow): ModCase => ({
  id: row.id,
  guildId: row.guild_id,
  userId: row.user_id,
  moderatorId: row.moderator_id,
  action: row.action,
  reason: row.reason,
  durationMs: row.duration_ms,
  active: row.active === 1,
  createdAt: row.created_at,
});

export class CaseRepository {
  constructor(private readonly db: Db) {}

  create(input: Omit<ModCase, 'id' | 'active' | 'createdAt'> & { createdAt?: number }): ModCase {
    const createdAt = input.createdAt ?? Date.now();
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO mod_cases (guild_id, user_id, moderator_id, action, reason, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.guildId, input.userId, input.moderatorId, input.action, input.reason, input.durationMs, createdAt);
    return { ...input, id: Number(lastInsertRowid), active: true, createdAt };
  }

  get(guildId: string, id: number): ModCase | null {
    const row = this.db.prepare('SELECT * FROM mod_cases WHERE guild_id = ? AND id = ?').get(guildId, id) as
      | CaseRow
      | undefined;
    return row ? toCase(row) : null;
  }

  history(guildId: string, userId: string, limit = 25): ModCase[] {
    return (
      this.db
        .prepare('SELECT * FROM mod_cases WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?')
        .all(guildId, userId, limit) as CaseRow[]
    ).map(toCase);
  }

  activeWarnings(guildId: string, userId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total FROM mod_cases
         WHERE guild_id = ? AND user_id = ? AND action IN ('warn', 'automod') AND active = 1`,
      )
      .get(guildId, userId) as { total: number };
    return row.total;
  }

  deactivate(guildId: string, id: number): boolean {
    return (
      this.db
        .prepare(
          `UPDATE mod_cases SET active = 0
           WHERE guild_id = ? AND id = ? AND action IN ('warn', 'automod') AND active = 1`,
        )
        .run(guildId, id).changes > 0
    );
  }
}
