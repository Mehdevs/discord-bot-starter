import type { Db } from '../../db/database.js';

export const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const MAX_COMMANDS_PER_GUILD = 100;

export function normalizeName(raw: string): string | null {
  const name = raw.trim().toLowerCase();
  return NAME_PATTERN.test(name) ? name : null;
}

export function renderResponse(template: string, vars: { user: string; username: string; server: string; channel: string; args: string }): string {
  return template.replace(/\{(user|username|server|channel|args)\}/g, (_, key: keyof typeof vars) => vars[key]);
}

export function parseTrigger(content: string, prefix: string): { name: string; args: string } | null {
  if (!content.startsWith(prefix)) return null;
  const [head = '', ...rest] = content.slice(prefix.length).trim().split(/\s+/);
  const name = normalizeName(head);
  return name ? { name, args: rest.join(' ') } : null;
}

export interface CustomCommand {
  name: string;
  response: string;
  createdBy: string;
  uses: number;
}

export class CustomCommandStore {
  constructor(private readonly db: Db) {}

  upsert(guildId: string, name: string, response: string, createdBy: string): 'created' | 'updated' | 'limit' {
    const exists = this.get(guildId, name);
    if (!exists && this.count(guildId) >= MAX_COMMANDS_PER_GUILD) return 'limit';
    this.db
      .prepare(
        `INSERT INTO custom_commands (guild_id, name, response, created_by, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (guild_id, name) DO UPDATE SET response = excluded.response`,
      )
      .run(guildId, name, response, createdBy, Date.now());
    return exists ? 'updated' : 'created';
  }

  remove(guildId: string, name: string): boolean {
    return this.db.prepare('DELETE FROM custom_commands WHERE guild_id = ? AND name = ?').run(guildId, name).changes > 0;
  }

  get(guildId: string, name: string): CustomCommand | null {
    const row = this.db
      .prepare('SELECT name, response, created_by AS createdBy, uses FROM custom_commands WHERE guild_id = ? AND name = ?')
      .get(guildId, name) as CustomCommand | undefined;
    return row ?? null;
  }

  use(guildId: string, name: string): CustomCommand | null {
    this.db.prepare('UPDATE custom_commands SET uses = uses + 1 WHERE guild_id = ? AND name = ?').run(guildId, name);
    return this.get(guildId, name);
  }

  list(guildId: string): CustomCommand[] {
    return this.db
      .prepare('SELECT name, response, created_by AS createdBy, uses FROM custom_commands WHERE guild_id = ? ORDER BY name')
      .all(guildId) as CustomCommand[];
  }

  search(guildId: string, prefix: string, limit = 25): string[] {
    return (
      this.db
        .prepare(`SELECT name FROM custom_commands WHERE guild_id = ? AND name LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?`)
        .all(guildId, `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, limit) as { name: string }[]
    ).map((r) => r.name);
  }

  count(guildId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS total FROM custom_commands WHERE guild_id = ?').get(guildId) as { total: number }).total;
  }
}
