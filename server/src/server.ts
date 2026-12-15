import http from "node:http";
import { WebSocketServer } from "ws";
import { createApp, type AppDependencies } from "./app.ts";

/** Public path of the WebSocket endpoint (under /api so it routes to this server). */
export const WS_PATH = "/api/ws";

/**
 * Builds the Node HTTP server: the Express app handles normal requests, and a
 * `ws` WebSocketServer handles upgrade requests on WS_PATH.
 *
 * Returns the server without listening, so each environment decides how to
 * run it: `index.ts` listens on a port locally, `vercel.ts` hands it to Vercel.
 */
export function createServer(deps: AppDependencies): http.Server {
  const server = http.createServer(createApp(deps));
  const wss = new WebSocketServer({ server, path: WS_PATH });

  // TEMPORARY (deploy test): echo every frame back. This only proves that
  // WebSocket upgrades reach this server through Vercel's routing. The real
  // gateway replaces it in milestone 4.
  wss.on("connection", (socket) => {
    socket.on("message", (data) => socket.send(data.toString()));
  });

  return server;
}
