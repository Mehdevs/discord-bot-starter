import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE guild_settings (
    guild_id   TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE mod_cases (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    action       TEXT NOT NULL,
    reason       TEXT,
    duration_ms  INTEGER,
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   INTEGER NOT NULL
  );
  CREATE INDEX idx_mod_cases_user ON mod_cases (guild_id, user_id);

  CREATE TABLE tickets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id    TEXT NOT NULL,
    channel_id  TEXT UNIQUE,
    owner_id    TEXT NOT NULL,
    subject     TEXT,
    status      TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    closed_at   INTEGER,
    closed_by   TEXT
  );
  CREATE INDEX idx_tickets_owner ON tickets (guild_id, owner_id, status);

  CREATE TABLE role_buttons (
    guild_id   TEXT NOT NULL,
    message_id TEXT NOT NULL,
    role_id    TEXT NOT NULL,
    PRIMARY KEY (message_id, role_id)
  );

  CREATE TABLE giveaways (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id     TEXT NOT NULL,
    channel_id   TEXT NOT NULL,
    message_id   TEXT UNIQUE,
    host_id      TEXT NOT NULL,
    prize        TEXT NOT NULL,
    winner_count INTEGER NOT NULL,
    ends_at      INTEGER NOT NULL,
    ended        INTEGER NOT NULL DEFAULT 0,
    winners      TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX idx_giveaways_due ON giveaways (ended, ends_at);

  CREATE TABLE giveaway_entries (
    giveaway_id INTEGER NOT NULL REFERENCES giveaways (id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL,
    PRIMARY KEY (giveaway_id, user_id)
  );

  CREATE TABLE polls (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT UNIQUE,
    author_id  TEXT NOT NULL,
    question   TEXT NOT NULL,
    options    TEXT NOT NULL,
    ends_at    INTEGER,
    closed     INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE poll_votes (
    poll_id      INTEGER NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL,
    option_index INTEGER NOT NULL,
    PRIMARY KEY (poll_id, user_id)
  );

  CREATE TABLE custom_commands (
    guild_id   TEXT NOT NULL,
    name       TEXT NOT NULL,
    response   TEXT NOT NULL,
    created_by TEXT NOT NULL,
    uses       INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, name)
  );
  `,
];

export function migrate(db: Db): number {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version] as string);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
  return MIGRATIONS.length;
}

export function openDatabase(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}
