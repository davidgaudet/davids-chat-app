import { config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createRealtimeBackend } from "./realtime/backend.ts";
import { createChatServer } from "./server.ts";

// Vercel entry point (see `entrypoint` in vercel.json). Vercel runs the
// exported Node HTTP server itself, including WebSocket upgrades, so we must
// not call listen() here. Vercel's build compiles this file and everything it
// imports, including the @chat/shared workspace package.
//
// On Vercel, DATABASE_URL (Neon) and REDIS_URL (Upstash) are set by their
// integrations, so this instance uses Postgres for data and Redis to share
// events and presence with every other instance.
const chatServer = createChatServer({
  db: openDatabase(config.database),
  backend: createRealtimeBackend({ redis: config.redis, offlineGraceMs: config.realtime.offlineGraceMs }),
  heartbeatIntervalMs: config.realtime.heartbeatIntervalMs,
});

export default chatServer.httpServer;
