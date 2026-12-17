# discord-bot-starter

[![CI](https://github.com/Mehdevs/discord-bot-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/Mehdevs/discord-bot-starter/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D22.12-339933)
![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2)
![License](https://img.shields.io/badge/license-MIT-blue)

A **production-ready, modular Discord bot template** built with discord.js v14 and TypeScript.
Turn features on or off per server, add your own module in one folder, and ship it with Docker.

- 🧩 **10 modules** — moderation, auto-mod, tickets, button roles, welcome/goodbye, logging, giveaways, polls, custom commands, core
- ⚙️ **Per-server configuration** stored in SQLite, validated with zod, editable from Discord
- 🌍 **English & French** out of the box (replies and slash command descriptions)
- 🔐 **Permission checks, role hierarchy checks, cooldowns** handled once in the router
- 📜 **Structured logging** with pino, **graceful shutdown**, versioned DB migrations
- ✅ **115 tests**, strict TypeScript, ESLint, GitHub Actions CI, Docker image

---

## Modules & commands

Every module can be **disabled globally** (`DISABLED_MODULES` env var) or **per server** (`/config module`).

| Module | Slash commands | What it does |
| --- | --- | --- |
| **core** | `/ping` `/help` `/config view\|module\|language\|reset` | Latency, help generated from loaded modules, per-server settings |
| **moderation** | `/ban` `/unban` `/kick` `/timeout` `/warn` `/warnings list\|remove` `/purge` | Actions with role-hierarchy checks, optional DM, numbered cases stored in SQLite, mod-log embeds |
| **automod** | `/automod status\|rule\|action\|exempt-role\|exempt-channel` | Spam (burst detection), invite links (own server allowed), excessive caps. Action: delete, warn or timeout |
| **tickets** | `/ticket setup\|panel\|close\|add\|remove` | Button panel → modal → private channel. Claim / close / reopen / delete with a `.txt` transcript posted to a log channel |
| **roles** | `/roles panel` | Up to 5 toggle buttons per panel; refuses managed, too-high or admin/moderation roles |
| **welcome** | `/welcome setup\|goodbye\|autorole\|test` | Embeds with `{user}` `{username}` `{server}` `{count}`, auto-roles (respects membership screening) |
| **logging** | `/logging channel\|modlog\|ignore` | Joins, leaves, message edits and deletions |
| **giveaways** | `/giveaway start\|end\|reroll\|list` | Button entry, crypto-random fair draw, survives restarts (scheduler reads the DB) |
| **polls** | `/poll create\|close` | Button voting (change or remove your vote), live progress bars, optional end time |
| **customCommands** | `/cc set\|remove\|list\|run\|prefix` | Text responses triggered by `/cc run` (autocomplete) or `!name` in chat |

## Architecture

```mermaid
flowchart LR
  subgraph Discord
    GW[Gateway events]
    INT[Interactions]
  end

  subgraph Bot["src/"]
    IDX[index.ts<br/>env + zod] --> BOT[bot.ts]
    BOT --> LOADER[core/loader<br/>auto-discovers modules/*]
    LOADER --> REG[(Registry<br/>commands · components · events)]
    INT --> ROUTER[core/interactions<br/>guild · module toggle · permissions · cooldown]
    ROUTER --> REG
    GW --> EVENTS[module event handlers]
    REG --> MODS[modules/*<br/>moderation · tickets · …]
    EVENTS --> MODS
    MODS --> CFG[GuildSettingsService<br/>zod schema + cache]
    MODS --> REPO[Repositories]
    CFG --> DB[(SQLite<br/>better-sqlite3)]
    REPO --> DB
    MODS --> I18N[i18n EN/FR]
    BOT --> LOG[pino logger]
    BOT --> SHUT[graceful shutdown]
  end
```

```
src/
├── index.ts               # entry: loads .env, validates it, starts the bot
├── bot.ts                 # wiring: client, DB, registry, events, shutdown
├── deploy-commands.ts     # registers slash commands (guild or global)
├── config/                # env schema + per-guild config schema (zod)
├── core/                  # loader, router, permissions, cooldowns, logger…
├── db/                    # SQLite connection, migrations, settings service
├── i18n/                  # translator + locales/en.ts, locales/fr.ts
└── modules/<name>/index.ts  # one folder per feature, auto-loaded
tests/                     # vitest, discord.js interactions are faked
```

## Quickstart (5 steps)

1. **Create the application** at <https://discord.com/developers/applications> → *Bot* → copy the token. Enable **Server Members Intent** and **Message Content Intent**.
2. **Install**: `git clone https://github.com/Mehdevs/discord-bot-starter && cd discord-bot-starter && npm ci` (Node.js 22.12+).
3. **Configure**: `cp .env.example .env` and fill `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` and (for development) `DEV_GUILD_ID`.
4. **Register the slash commands**: `npm run deploy` (to `DEV_GUILD_ID` instantly, or globally if it is empty / with `-- --global`).
5. **Run**: `npm run dev` (watch mode, pretty logs) — or `docker compose up -d --build` in production.

Invite the bot with the `bot` and `applications.commands` scopes. The modules need these permissions: Manage Roles, Manage Channels, Kick/Ban/Moderate Members, Manage Messages, Read Message History, Send Messages, Embed Links, Attach Files.

> Free 24/7 hosting options and production tips: see [docs/HOSTING.md](docs/HOSTING.md).

## Add your own module

Create `src/modules/<name>/index.ts` and default-export a module — the loader picks it up automatically, the router handles permissions/cooldowns/toggles, and the deploy script registers its commands.

```ts
// src/modules/fun/index.ts
import { Events, SlashCommandBuilder } from 'discord.js';
import { defineEvent, defineModule, type SlashCommand } from '../../core/types.js';

const coin: SlashCommand = {
  data: new SlashCommandBuilder().setName('coin').setDescription('Flip a coin'),
  cooldown: 5,
  async execute(interaction) {
    await interaction.reply(Math.random() < 0.5 ? 'Heads' : 'Tails');
  },
};

const onReady = defineEvent({
  name: Events.ClientReady,
  once: true,
  execute: (ctx, client) => ctx.logger.info(`fun module ready as ${client.user.tag}`),
});

export default defineModule({
  name: 'fun',
  commands: [coin],
  events: [onReady],
});
```

Then, to make it toggleable per server and translatable:

1. Add `'fun'` to `MODULE_NAMES` in `src/config/guild.ts` so it becomes a `/config module` choice (modules not listed there are always on).
2. Add your strings to `src/i18n/locales/en.ts` and `fr.ts` (a test fails if keys or placeholders differ) and use `localize(builder, 'cmd.coin')` for descriptions.
3. Need storage? Append a migration to `MIGRATIONS` in `src/db/database.ts` and write a small repository class (`repo(ctx.db, MyRepository)` caches it).
4. Buttons/selects/modals: register a `ComponentHandler` with `id: 'fun:something'`; custom ids like `fun:something:arg1:arg2` are routed with `args = ['arg1', 'arg2']`.
5. Background jobs: implement `start(ctx)` / `stop()` on the module — `stop` runs during graceful shutdown.

Available on every handler context: `client`, `db`, `env`, `logger`, `settings`, `cooldowns`, `registry` — plus `config`, `locale` and `t()` for commands and components.

## Configuration

### Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DISCORD_TOKEN` | ✅ | — | Bot token |
| `DISCORD_CLIENT_ID` | ✅ | — | Application ID (used to deploy commands) |
| `DEV_GUILD_ID` | | — | Deploy commands to this guild only (instant updates) |
| `OWNER_IDS` | | — | Comma-separated user IDs: bypass cooldowns, can use `ownerOnly` commands |
| `DISABLED_MODULES` | | — | Comma-separated modules never loaded (e.g. `polls,giveaways`) |
| `DATABASE_PATH` | | `./data/bot.sqlite` | SQLite file (created automatically) |
| `DEFAULT_LOCALE` | | `en` | `en` or `fr`, used when neither the server nor the user locale is supported |
| `LOG_LEVEL` | | `info` | `fatal` `error` `warn` `info` `debug` `trace` `silent` |
| `NODE_ENV` | | `development` | `development` enables pretty logs |

### Per-server settings (stored in SQLite, edited from Discord)

| Setting | Command | Default |
| --- | --- | --- |
| Enabled modules | `/config module` | all enabled |
| Language | `/config language` | auto (Discord locale) |
| Mod-log channel, DM on action | `/logging modlog` | none, DM on |
| Auto-mod rules, action, exemptions | `/automod …` | spam + invites on, caps off, action `delete` |
| Ticket category, staff role, transcripts, max open | `/ticket setup` | none, 1 per user |
| Welcome / goodbye channel and message, auto-roles | `/welcome …` | none |
| Log channel, ignored channels | `/logging channel`, `/logging ignore` | none |
| Custom command prefix | `/cc prefix` | `!` |

The full schema with limits lives in [`src/config/guild.ts`](src/config/guild.ts); older stored configs are upgraded automatically with the defaults.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Run from source with hot reload |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm run deploy` / `deploy:prod` / `deploy:dry` | Register commands (source / compiled / print JSON only). Flags: `--global`, `--clear` |
| `npm test` | Vitest suite |
| `npm run lint` / `npm run typecheck` | ESLint / `tsc --noEmit` |
| `npm run check` | All of the above |

## Need a custom bot?

This template is the base I use for client work. If you need a bot tailored to your community — custom features, dashboards, integrations, hosting set up for you — **→ Fiverr: https://www.fiverr.com/mehdevs**

## License

[MIT](LICENSE) © 2026 Mehdi Sraïeb
