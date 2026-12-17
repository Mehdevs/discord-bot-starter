import {
  applyGuildConfigPatch,
  defaultGuildConfig,
  parseGuildConfig,
  type DeepPartial,
  type GuildConfig,
  type ModuleName,
} from '../config/guild.js';
import type { Db } from './database.js';

export class GuildSettingsService {
  private readonly cache = new Map<string, GuildConfig>();

  constructor(private readonly db: Db) {}

  get(guildId: string): GuildConfig {
    const cached = this.cache.get(guildId);
    if (cached) return cached;
    const row = this.db.prepare('SELECT data FROM guild_settings WHERE guild_id = ?').get(guildId) as
      | { data: string }
      | undefined;
    const config = row ? parseGuildConfig(safeJson(row.data)) : defaultGuildConfig();
    this.cache.set(guildId, config);
    return config;
  }

  update(guildId: string, patch: DeepPartial<GuildConfig>): GuildConfig {
    const next = applyGuildConfigPatch(this.get(guildId), patch);
    this.db
      .prepare(
        `INSERT INTO guild_settings (guild_id, data, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (guild_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(guildId, JSON.stringify(next), Date.now());
    this.cache.set(guildId, next);
    return next;
  }

  isEnabled(guildId: string, module: ModuleName): boolean {
    return this.get(guildId).modules[module];
  }

  reset(guildId: string): void {
    this.db.prepare('DELETE FROM guild_settings WHERE guild_id = ?').run(guildId);
    this.cache.delete(guildId);
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
