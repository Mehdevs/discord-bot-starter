import { describe, expect, it } from 'vitest';
import {
  applyGuildConfigPatch,
  deepMerge,
  defaultGuildConfig,
  isModuleEnabled,
  parseGuildConfig,
} from '../src/config/guild.js';
import { GuildSettingsService } from '../src/db/guildSettings.js';
import { GUILD_ID, memoryDb } from './helpers.js';

describe('guild config schema', () => {
  it('builds a complete default config', () => {
    const config = defaultGuildConfig();
    expect(config.locale).toBeNull();
    expect(Object.values(config.modules).every(Boolean)).toBe(true);
    expect(config.automod.spam).toEqual({ enabled: true, maxMessages: 5, intervalSeconds: 5 });
    expect(config.tickets.maxOpenPerUser).toBe(1);
  });

  it('deep merges nested patches without touching siblings', () => {
    const merged = deepMerge({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: 5 }, d: [2, 3] });
    expect(merged).toEqual({ a: { b: 5, c: 2 }, d: [2, 3] });
  });

  it('applies valid patches and rejects invalid ones', () => {
    const config = applyGuildConfigPatch(defaultGuildConfig(), { automod: { caps: { enabled: true } }, locale: 'fr' });
    expect(config.automod.caps.enabled).toBe(true);
    expect(config.automod.caps.maxRatio).toBe(0.7);
    expect(config.locale).toBe('fr');
    expect(() => applyGuildConfigPatch(config, { automod: { spam: { maxMessages: 0 } } })).toThrow();
    expect(() => applyGuildConfigPatch(config, { logging: { channelId: 'not-a-snowflake' } })).toThrow();
  });

  it('fills missing keys from older stored payloads', () => {
    const parsed = parseGuildConfig({ modules: { polls: false } });
    expect(parsed.modules.polls).toBe(false);
    expect(parsed.modules.moderation).toBe(true);
    expect(parsed.welcome.message).toContain('{user}');
  });

  it('treats core and third-party modules as always enabled', () => {
    const config = applyGuildConfigPatch(defaultGuildConfig(), { modules: { polls: false } });
    expect(isModuleEnabled(config, 'polls')).toBe(false);
    expect(isModuleEnabled(config, 'core')).toBe(true);
    expect(isModuleEnabled(config, 'my-custom-module')).toBe(true);
  });

  it('falls back to defaults on corrupted payloads', () => {
    expect(parseGuildConfig({ modules: 'broken' })).toEqual(defaultGuildConfig());
  });
});

describe('GuildSettingsService', () => {
  it('persists updates and serves them from a fresh instance', () => {
    const db = memoryDb();
    new GuildSettingsService(db).update(GUILD_ID, { modules: { giveaways: false }, customCommands: { prefix: '?' } });
    const fresh = new GuildSettingsService(db);
    expect(fresh.isEnabled(GUILD_ID, 'giveaways')).toBe(false);
    expect(fresh.get(GUILD_ID).customCommands.prefix).toBe('?');
  });

  it('can clear the locale back to auto with null', () => {
    const service = new GuildSettingsService(memoryDb());
    service.update(GUILD_ID, { locale: 'fr' });
    expect(service.update(GUILD_ID, { locale: null }).locale).toBeNull();
  });

  it('does not persist an invalid patch', () => {
    const service = new GuildSettingsService(memoryDb());
    expect(() => service.update(GUILD_ID, { tickets: { maxOpenPerUser: 99 } })).toThrow();
    expect(service.get(GUILD_ID).tickets.maxOpenPerUser).toBe(1);
  });

  it('resets to defaults', () => {
    const db = memoryDb();
    const service = new GuildSettingsService(db);
    service.update(GUILD_ID, { modules: { polls: false } });
    service.reset(GUILD_ID);
    expect(service.isEnabled(GUILD_ID, 'polls')).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get()).toEqual({ n: 0 });
  });

  it('recovers from corrupted JSON rows', () => {
    const db = memoryDb();
    db.prepare('INSERT INTO guild_settings VALUES (?, ?, ?)').run(GUILD_ID, '{not json', Date.now());
    expect(new GuildSettingsService(db).get(GUILD_ID)).toEqual(defaultGuildConfig());
  });
});
