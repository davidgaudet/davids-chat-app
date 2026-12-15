import { config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createRealtimeBackend } from "./realtime/backend.ts";
import { createChatServer } from "./server.ts";

// Local-development entry point: start the server on a port.
// (On Vercel, `vercel.ts` is the entry point instead.)
const db = openDatabase(config.database);
const backend = createRealtimeBackend({ redis: config.redis, offlineGraceMs: config.realtime.offlineGraceMs });
const chatServer = createChatServer({
  db,
  backend,
  heartbeatIntervalMs: config.realtime.heartbeatIntervalMs,
});

chatServer.httpServer.listen(config.port, () => {
  const database =
    config.database.kind === "postgres"
      ? "Postgres (DATABASE_URL)"
      : `PGlite at ${config.database.dataDir}`;
  const realtime = backend.kind === "redis" ? "Redis (REDIS_URL)" : "in-memory";
  console.log(
    `[server] listening on http://localhost:${config.port}, database: ${database}, realtime: ${realtime}`,
  );
});

// Shut down cleanly on Ctrl+C or restart, so PGlite's files are left consistent.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await chatServer.close();
    await db.close();
    process.exit(0);
  });
}
