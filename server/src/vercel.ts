import { createServer } from "./server.ts";

// Vercel entry point (see `entrypoint` in vercel.json). Vercel runs the
// exported Node HTTP server itself, including WebSocket upgrades, so we must
// not call listen() here. Vercel's build compiles this file and everything it
// imports, including the @chat/shared workspace package.
export default createServer();
