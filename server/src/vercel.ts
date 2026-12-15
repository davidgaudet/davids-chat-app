import { createServer } from "./server.ts";

// Vercel entry point. Vercel runs the exported Node HTTP server itself
// (including WebSocket upgrades), so we must not call listen() here.
// This file is bundled into dist/vercel.mjs by scripts/build.mjs.
export default createServer();
