import { openDatabase, type Database } from "./database.ts";

/** A fresh in-memory PGlite database with the schema applied. */
export function openTestDatabase(): Database {
  return openDatabase({ kind: "pglite", dataDir: "memory://" });
}

/** Empties every table and restarts ids at 1. Faster than a new database per test. */
export async function resetDatabase(db: Database): Promise<void> {
  await db.query("TRUNCATE messages, users RESTART IDENTITY CASCADE");
}
