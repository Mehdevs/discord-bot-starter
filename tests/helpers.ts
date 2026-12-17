import { vi } from 'vitest';
import type { Client } from 'discord.js';
import { parseEnv } from '../src/config/env.js';
import { CooldownManager } from '../src/core/cooldowns.js';
import type { Registry } from '../src/core/loader.js';
import type { Logger } from '../src/core/logger.js';
import type { BotContext } from '../src/core/types.js';
import { openDatabase, type Db } from '../src/db/database.js';
import { GuildSettingsService } from '../src/db/guildSettings.js';

export const GUILD_ID = '100000000000000001';
export const USER_ID = '200000000000000002';
export const OTHER_ID = '300000000000000003';
export const OWNER_ID = '400000000000000004';

export function memoryDb(): Db {
  return openDatabase(':memory:');
}

export function fakeLogger(): Logger {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn(), trace: vi.fn() };
  return logger as unknown as Logger;
}

export function testEnv(overrides: Record<string, string> = {}) {
  return parseEnv({
    DISCORD_TOKEN: 'test-token',
    DISCORD_CLIENT_ID: '123456789012345678',
    OWNER_IDS: OWNER_ID,
    NODE_ENV: 'test',
    ...overrides,
  });
}

export function testContext(registry: Registry, now?: () => number): BotContext {
  const db = memoryDb();
  return {
    client: {} as Client,
    db,
    env: testEnv(),
    logger: fakeLogger(),
    settings: new GuildSettingsService(db),
    cooldowns: new CooldownManager(now),
    registry,
  };
}
