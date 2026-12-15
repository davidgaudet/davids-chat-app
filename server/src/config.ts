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
  /**
   * REDIS_URL set (on Vercel, by the Upstash integration): share events and
   * presence through Redis, so every server instance sees the same thing.
   * Unset (local development): keep them in memory, which is correct for one
   * process. Keys are prefixed because this Redis is shared with another
   * project.
   */
  redis: process.env.REDIS_URL
    ? { url: process.env.REDIS_URL, keyPrefix: process.env.REDIS_KEY_PREFIX ?? "davids-chat:" }
    : null,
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
