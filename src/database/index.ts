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

logger.info("SQLite database initialized", { path: resolve(config.DATABASE_PATH) });

export function closeDatabase(): void {
  if (database.open) database.close();
}
