import 'dotenv/config';
import { EnvError, parseEnv } from './config/env.js';
import { startBot } from './bot.js';

try {
  await startBot(parseEnv());
} catch (error) {
  process.stderr.write(`${error instanceof EnvError ? error.message : String((error as Error)?.stack ?? error)}\n`);
  process.exit(1);
}
