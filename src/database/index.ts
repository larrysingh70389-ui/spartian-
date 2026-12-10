import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { config } from "../config.js";
import { logger } from "../logger.js";

mkdirSync(dirname(resolve(config.DATABASE_PATH)), { recursive: true });
export const database: Database.Database = new Database(resolve(config.DATABASE_PATH));
database.pragma("journal_mode = WAL");
database.pragma("foreign_keys = ON");
database.pragma("busy_timeout = 5000");

database.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const migrations = [
  {
    name: "001_reminders",
    sql: `
      CREATE TABLE IF NOT EXISTS reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        message TEXT NOT NULL,
        remind_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'sent', 'failed', 'cancelled')),
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, remind_at);
      CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, status, remind_at);
    `
  },
  {
    name: "002_templates",
    sql: `
      CREATE TABLE IF NOT EXISTS templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL COLLATE NOCASE,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(user_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_templates_user ON templates(user_id, name COLLATE NOCASE);
    `
  },
  {
    name: "003_crypto_addresses",
    sql: `
      CREATE TABLE IF NOT EXISTS crypto_addresses (
        user_id TEXT NOT NULL,
        network TEXT NOT NULL,
        address TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(user_id, network)
      );
    `
  }
];

const applyMigration = database.transaction(() => {
  for (const migration of migrations) {
    const exists = database.prepare("SELECT 1 FROM schema_migrations WHERE name = ?").get(migration.name);
    if (exists) continue;
    database.exec(migration.sql);
    database.prepare("INSERT INTO schema_migrations (name) VALUES (?)").run(migration.name);
    logger.info("Database migration applied", { name: migration.name });
  }
});
applyMigration();
logger.info("SQLite database initialized", { path: resolve(config.DATABASE_PATH) });

export function closeDatabase(): void {
  if (database.open) database.close();
}
