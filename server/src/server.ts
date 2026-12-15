import http from "node:http";
import { createApp } from "./app.ts";
import type { Database } from "./db/database.ts";
import { createMessagesRepository } from "./db/messages-repository.ts";
import { createUsersRepository } from "./db/users-repository.ts";
import type { RealtimeBackend } from "./realtime/backend.ts";
import { attachGateway } from "./realtime/gateway.ts";
import { createChatService } from "./services/chat-service.ts";

export type ChatServerOptions = {
  db: Database;
  /** Event fan-out and presence: in-memory (one process) or Redis (many instances). */
  backend: RealtimeBackend;
  /** How often the gateway pings each socket to detect dead connections. */
  heartbeatIntervalMs: number;
};

export type ChatServer = {
  /** HTTP and WebSocket on one Node server. Not listening yet. */
  httpServer: http.Server;
  /** Disconnects everyone, stops the server and closes the backend. The database is the caller's to close. */
  close(): Promise<void>;
};

/**
 * The composition root: the one place that builds every layer and wires them
 * together. Everything else receives its dependencies instead of importing
 * them, which is what lets the tests run the real thing on a throwaway
 * database, with either backend, and even as several instances at once.
 */
export function createChatServer({ db, backend, heartbeatIntervalMs }: ChatServerOptions): ChatServer {
  const { events, presence } = backend;

  // Data access
  const users = createUsersRepository(db);
  const messages = createMessagesRepository(db);

  // Application logic
  const chat = createChatService({ users, messages, events });

  // Transport: HTTP routes plus the WebSocket gateway, sharing one server
  const httpServer = http.createServer(createApp({ db, chat }));
  const gateway = attachGateway({ server: httpServer, chat, presence, events, heartbeatIntervalMs });

  return {
    httpServer,
    async close() {
      gateway.close();
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        httpServer.closeAllConnections(); // don't wait for idle keep-alive connections
      });
      await backend.close();
    },
  };
}
