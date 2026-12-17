import { Events } from 'discord.js';
import type { Env } from './config/env.js';
import { createClient } from './core/client.js';
import { CooldownManager } from './core/cooldowns.js';
import { createInteractionHandler } from './core/interactions.js';
import { buildRegistry, discoverModules } from './core/loader.js';
import { createLogger } from './core/logger.js';
import { createShutdown } from './core/shutdown.js';
import type { BotContext } from './core/types.js';
import { openDatabase } from './db/database.js';
import { GuildSettingsService } from './db/guildSettings.js';

export async function startBot(env: Env): Promise<void> {
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
  const db = openDatabase(env.DATABASE_PATH);
  const client = createClient();
  const registry = buildRegistry(await discoverModules(), env.DISABLED_MODULES);
  const ctx: BotContext = {
    client,
    db,
    env,
    logger,
    settings: new GuildSettingsService(db),
    cooldowns: new CooldownManager(),
    registry,
  };

  logger.info(
    { modules: registry.modules.map((m) => m.name), commands: registry.commands.size },
    'Modules loaded',
  );

  for (const event of registry.events) {
    const listener = async (...args: unknown[]) => {
      try {
        await (event.execute as (c: BotContext, ...a: unknown[]) => unknown)(ctx, ...args);
      } catch (error) {
        logger.error({ err: error, event: event.name, module: event.module }, 'Event handler failed');
      }
    };
    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
  }

  client.on(Events.InteractionCreate, createInteractionHandler(registry, ctx));
  client.on(Events.Error, (error) => logger.error({ err: error }, 'Client error'));
  client.on(Events.Warn, (message) => logger.warn(message));

  const sweeper = setInterval(() => ctx.cooldowns.sweep(), 60_000);
  sweeper.unref();

  client.once(Events.ClientReady, async (ready) => {
    logger.info({ user: ready.user.tag, guilds: ready.guilds.cache.size }, 'Bot is online');
    for (const module of registry.modules) {
      try {
        await module.start?.(ctx);
      } catch (error) {
        logger.error({ err: error, module: module.name }, 'Module failed to start');
      }
    }
  });

  const shutdown = createShutdown(
    [
      { name: 'cooldown-sweeper', run: () => clearInterval(sweeper) },
      ...registry.modules.map((m) => ({ name: `module:${m.name}`, run: () => m.stop?.() })),
      { name: 'discord', run: () => client.destroy() },
      { name: 'database', run: () => db.close() },
      { name: 'logger', run: () => new Promise<void>((resolve) => logger.flush(() => resolve())) },
    ],
    logger,
  );

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'Unhandled promise rejection'));
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Uncaught exception');
    void shutdown('uncaughtException');
  });

  await client.login(env.DISCORD_TOKEN);
}
