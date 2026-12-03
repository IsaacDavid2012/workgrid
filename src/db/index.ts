import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { getConfig } from "../lib/config";

export type WorkGridDb = BetterSQLite3Database<typeof schema>;

interface GlobalDbState {
  __workgridSqlite?: Database.Database | null;
  __workgridDb?: WorkGridDb | null;
}

const g = globalThis as unknown as GlobalDbState;

export function getSqlite(): Database.Database {
  if (g.__workgridSqlite) return g.__workgridSqlite;

  const { dbPath } = getConfig();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");

  g.__workgridSqlite = sqlite;
  return sqlite;
}

export function getDb(): WorkGridDb {
  if (g.__workgridDb) return g.__workgridDb;
  g.__workgridDb = drizzle(getSqlite(), { schema });
  return g.__workgridDb;
}

export function closeDb(): void {
  if (g.__workgridSqlite) {
    try {
      g.__workgridSqlite.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // Best-effort checkpoint on shutdown
    }
    g.__workgridSqlite.close();
    g.__workgridSqlite = null;
    g.__workgridDb = null;
  }
}
