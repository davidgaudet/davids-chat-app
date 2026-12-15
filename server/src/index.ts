import { config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createChatServer } from "./server.ts";

// Local-development entry point: start the server on a port.
// (On Vercel, `vercel.ts` is the entry point instead.)
const db = openDatabase(config.database);
const chatServer = createChatServer({ db, realtime: config.realtime });

chatServer.httpServer.listen(config.port, () => {
  const where =
    config.database.kind === "postgres"
      ? "Postgres (DATABASE_URL)"
      : `PGlite at ${config.database.dataDir}`;
  console.log(`[server] listening on http://localhost:${config.port}, database: ${where}`);
});

// Shut down cleanly on Ctrl+C or restart, so PGlite's files are left consistent.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await chatServer.close();
    await db.close();
    process.exit(0);
  });
}
