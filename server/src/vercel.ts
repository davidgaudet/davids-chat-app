import { config } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createChatServer } from "./server.ts";

// Vercel entry point (see `entrypoint` in vercel.json). Vercel runs the
// exported Node HTTP server itself, including WebSocket upgrades, so we must
// not call listen() here. Vercel's build compiles this file and everything it
// imports, including the @chat/shared workspace package.
//
// On Vercel, DATABASE_URL is set by the Neon integration, so `config.database`
// points at Neon.
const chatServer = createChatServer({
  db: openDatabase(config.database),
  realtime: config.realtime,
});

export default chatServer.httpServer;
