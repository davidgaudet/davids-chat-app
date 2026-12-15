import http from "node:http";
import { createApp } from "./app.ts";
import type { Database } from "./db/database.ts";
import { createMessagesRepository } from "./db/messages-repository.ts";
import { createUsersRepository } from "./db/users-repository.ts";
import { createInMemoryEventBus, type EventBus } from "./realtime/event-bus.ts";
import { attachGateway } from "./realtime/gateway.ts";
import { createInMemoryPresence } from "./realtime/presence.ts";
import { createChatService } from "./services/chat-service.ts";

export type RealtimeTiming = {
  /** How often the gateway pings each socket to detect dead connections. */
  heartbeatIntervalMs: number;
  /** How long a user with no open connections still counts as online. */
  offlineGraceMs: number;
};

export type ChatServerOptions = {
  db: Database;
  realtime: RealtimeTiming;
  /** Defaults to in-memory (single process). */
  events?: EventBus;
};

export type ChatServer = {
  /** HTTP and WebSocket on one Node server. Not listening yet. */
  httpServer: http.Server;
  /** Disconnects everyone and stops the server. The database is the caller's to close. */
  close(): Promise<void>;
};

/**
 * The composition root: the one place that builds every layer and wires them
 * together. Everything else receives its dependencies instead of importing
 * them, which is what lets the tests run the real thing on a throwaway
 * database.
 */
export function createChatServer({
  db,
  realtime,
  events = createInMemoryEventBus(),
}: ChatServerOptions): ChatServer {
  // Data access
  const users = createUsersRepository(db);
  const messages = createMessagesRepository(db);

  // Application logic
  const chat = createChatService({ users, messages, events });

  // Transport: HTTP routes plus the WebSocket gateway, sharing one server
  const httpServer = http.createServer(createApp({ db, chat }));
  const presence = createInMemoryPresence({ events, offlineGraceMs: realtime.offlineGraceMs });
  const gateway = attachGateway({
    server: httpServer,
    chat,
    presence,
    events,
    heartbeatIntervalMs: realtime.heartbeatIntervalMs,
  });

  return {
    httpServer,
    async close() {
      gateway.close();
      presence.close();
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        httpServer.closeAllConnections(); // don't wait for idle keep-alive connections
      });
    },
  };
}
