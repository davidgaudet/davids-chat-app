import { fileURLToPath } from "node:url";
import type { DatabaseOptions } from "./db/database.ts";

/**
 * Runtime configuration, read once from environment variables.
 * Everything has a local-development default, so the app runs with no setup.
 */
export const config = {
  port: Number(process.env.PORT ?? 3001),
  database: databaseOptions(),
  realtime: {
    // A dead connection is noticed within two intervals (15 to 30 seconds).
    heartbeatIntervalMs: 15_000,
    // Long enough to cover a page refresh or a quick reconnect.
    offlineGraceMs: 5_000,
  },
};

/**
 * DATABASE_URL set (on Vercel, by the Neon integration): use that Postgres.
 * Unset (local development): use PGlite, keeping its files in server/data/.
 */
function databaseOptions(): DatabaseOptions {
  const url = process.env.DATABASE_URL;
  if (url) return { kind: "postgres", url };
  const dataDir =
    process.env.PGLITE_DATA_DIR ??
    fileURLToPath(new URL("../data/pglite", import.meta.url));
  return { kind: "pglite", dataDir };
}
