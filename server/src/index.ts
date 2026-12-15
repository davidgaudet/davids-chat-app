import { config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createServer } from "./server.ts";

// Local-development entry point: start the server on a port.
// (On Vercel, `vercel.ts` is the entry point instead.)
const db = openDatabase(config.database);
const server = createServer({ db });

server.listen(config.port, () => {
  const where =
    config.database.kind === "postgres"
      ? "Postgres (DATABASE_URL)"
      : `PGlite at ${config.database.dataDir}`;
  console.log(`[server] listening on http://localhost:${config.port}, database: ${where}`);
});

// Close the database cleanly on Ctrl+C or restart, so PGlite's files are
// left consistent.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    server.close();
    await db.close();
    process.exit(0);
  });
}
