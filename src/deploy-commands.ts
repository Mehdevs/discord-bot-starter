import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { EnvError, parseEnv } from './config/env.js';
import { buildCommandPayload } from './core/commandPayload.js';
import { buildRegistry, discoverModules } from './core/loader.js';

const args = new Set(process.argv.slice(2));
const write = (line: string) => process.stdout.write(`${line}\n`);

try {
  const env = parseEnv();
  const global = args.has('--global') || !env.DEV_GUILD_ID;
  const clear = args.has('--clear');
  const body = clear ? [] : buildCommandPayload(buildRegistry(await discoverModules(), env.DISABLED_MODULES));

  if (args.has('--dry-run')) {
    write(JSON.stringify(body, null, 2));
    process.exit(0);
  }

  const rest = new REST().setToken(env.DISCORD_TOKEN);
  const route = global
    ? Routes.applicationCommands(env.DISCORD_CLIENT_ID)
    : Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DEV_GUILD_ID as string);

  const result = (await rest.put(route, { body })) as unknown[];
  write(
    `${clear ? 'Cleared' : 'Deployed'} ${result.length} command(s) ${global ? 'globally' : `to guild ${env.DEV_GUILD_ID}`}.`,
  );
} catch (error) {
  process.stderr.write(`${error instanceof EnvError ? error.message : String(error)}\n`);
  process.exit(1);
}
