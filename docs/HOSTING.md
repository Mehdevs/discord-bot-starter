# Hosting your bot 24/7 for free (or almost)

A Discord bot is a **long-running process** that keeps a WebSocket connection open to the Discord gateway. That rules out anything that only runs code when an HTTP request arrives (classic serverless functions, static hosting, "sleep when idle" web tiers). Keep this checklist in mind and verify each point against the provider's **current** terms — free offers change often, so this guide deliberately does not recommend a specific company.

## What to look for

| Requirement | Why it matters |
| --- | --- |
| Background worker / always-on process | The bot must stay connected; a service that sleeps after N minutes without HTTP traffic will drop offline. |
| Persistent disk or volume | The SQLite database (`DATABASE_PATH`) stores configuration, cases, tickets, giveaways… An ephemeral filesystem loses it on every restart. |
| ~256 MB RAM | Enough for one small/medium server. Large servers with many cached members need more. |
| Outbound internet, no inbound port | The bot only makes outgoing connections. You do not need a domain, TLS or an open port. |
| Docker or Node.js 22+ support | Either run the provided `Dockerfile` or `npm ci && npm run build && npm start`. |
| No card-required surprise billing | Some "free" tiers require a payment method and bill when you exceed quotas. Set budget alerts if so. |

## Options

### 1. A computer you already own
An old laptop, a mini PC or a single-board computer (ARM64 is supported by `better-sqlite3` prebuilt binaries and by the official Node.js Docker images) is the most reliable free option. Install Docker, copy the project and run:

```bash
cp .env.example .env   # fill in your token
docker compose up -d --build
docker compose run --rm deploy-commands
```

`restart: unless-stopped` brings the bot back after reboots and crashes.

### 2. Always-free virtual machines from cloud providers
Several large cloud providers offer a small VM that stays free indefinitely within usage limits. A VM gives you full control: install Docker and use the same commands as above. Check the region, the egress allowance and whether the instance can be reclaimed when idle.

### 3. Container / app platforms with a free tier
Some platforms run a container from your Git repository. Make sure the free tier allows **background workers** (not only web services) and offers a **persistent volume**; otherwise move the database to a mounted volume or upgrade. Set the environment variables from `.env.example` in the platform dashboard and use `node dist/index.js` as the start command.

### 4. Cheap paid VPS
If uptime matters (a client's community, a paid gig), a low-cost VPS is usually worth it: predictable resources, no sleeping, real backups.

## Production tips

- **Deploy commands once per change**, not on every start: `npm run deploy:prod` (or the `deploy-commands` compose service). Global commands can take a while to propagate; use `DEV_GUILD_ID` while developing.
- **Back up the database**: copy `data/bot.sqlite` while the bot is stopped, or use `sqlite3 data/bot.sqlite ".backup backup.sqlite"` while it runs (WAL mode is enabled).
- **Logs are JSON in production** (pino). Pipe them to a file or a log viewer; set `LOG_LEVEL=debug` temporarily when troubleshooting.
- **Graceful shutdown**: the bot handles `SIGTERM`/`SIGINT`, stops schedulers, closes the gateway connection and the database. Give it a few seconds (`stop_grace_period` in compose).
- **Privileged intents**: enable *Server Members Intent* and *Message Content Intent* in the Developer Portal, otherwise login fails with "Used disallowed intents".
