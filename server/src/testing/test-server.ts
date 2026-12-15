import type { AddressInfo } from "node:net";
import {
  WS_PATH,
  type ChatMessage,
  type JoinResponse,
  type PostMessageResponse,
  type ServerEvent,
  type User,
} from "@chat/shared";
import { WebSocket } from "ws";
import type { Database } from "../db/database.ts";
import { openTestDatabase } from "../db/test-helpers.ts";
import { createInMemoryBackend, type RealtimeBackend } from "../realtime/backend.ts";
import { createChatServer } from "../server.ts";

/**
 * Test helpers: a real server (HTTP and WebSocket) on a random port, backed by
 * an in-memory database, plus a WebSocket client that records what it
 * receives.
 */

/** Short timings so heartbeat and grace-period tests run in milliseconds. */
export const TEST_TIMING = { heartbeatIntervalMs: 50, offlineGraceMs: 150 } as const;

/** Redis presence timings to match: renew often, expire fast. */
export const TEST_REDIS_PRESENCE_TIMING = {
  refreshIntervalMs: 50,
  connectionTtlMs: 300,
  sweepIntervalMs: 50,
} as const;

export type TestServer = {
  baseUrl: string;
  wsUrl: string;
  close(): Promise<void>;
};

export type TestServerOptions = {
  /** Defaults to a fresh in-memory database, closed with the server. Pass one to share it between servers. */
  db?: Database;
  /** Defaults to a fresh in-memory backend. */
  backend?: RealtimeBackend;
};

export async function startTestServer({ db, backend }: TestServerOptions = {}): Promise<TestServer> {
  const ownsDb = !db;
  const database = db ?? openTestDatabase();
  const chatServer = createChatServer({
    db: database,
    backend: backend ?? createInMemoryBackend({ offlineGraceMs: TEST_TIMING.offlineGraceMs }),
    heartbeatIntervalMs: TEST_TIMING.heartbeatIntervalMs,
  });
  await new Promise<void>((resolve) => chatServer.httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = chatServer.httpServer.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}${WS_PATH}`,
    async close() {
      await chatServer.close();
      if (ownsDb) await database.close();
    },
  };
}

export type TestClient = {
  socket: WebSocket;
  /** Every event received so far, in order. */
  events: ServerEvent[];
  /** The first event, already received or still to come, that matches. */
  waitFor(predicate: (event: ServerEvent) => boolean, timeoutMs?: number): Promise<ServerEvent>;
  /** Resolves when the socket closes, with the server's close code. */
  closed: Promise<{ code: number; reason: string }>;
  close(): Promise<void>;
};

export type ConnectOptions = {
  userId?: number;
  /**
   * false makes the client ignore the server's pings, as a browser on a
   * laptop whose lid just closed would.
   */
  autoPong?: boolean;
};

export async function connectClient(
  wsUrl: string,
  { userId, autoPong = true }: ConnectOptions = {},
): Promise<TestClient> {
  const url = userId === undefined ? wsUrl : `${wsUrl}?userId=${userId}`;
  const socket = new WebSocket(url, { autoPong });
  const events: ServerEvent[] = [];
  const waiters = new Set<{ predicate: (e: ServerEvent) => boolean; resolve: (e: ServerEvent) => void }>();

  socket.on("message", (data) => {
    const event = JSON.parse(data.toString()) as ServerEvent;
    events.push(event);
    for (const waiter of waiters) {
      if (waiter.predicate(event)) {
        waiters.delete(waiter);
        waiter.resolve(event);
      }
    }
  });

  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
  });

  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });

  return {
    socket,
    events,
    closed,
    waitFor(predicate, timeoutMs = 2_000) {
      const already = events.find(predicate);
      if (already) return Promise.resolve(already);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve };
        waiters.add(waiter);
        setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error(`No matching event within ${timeoutMs} ms. Got: ${JSON.stringify(events)}`));
        }, timeoutMs);
      });
    },
    async close() {
      if (socket.readyState === WebSocket.CLOSED) return;
      socket.close();
      await closed;
    },
  };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** POST /api/join and return the user. */
export async function join(baseUrl: string, name: string): Promise<User> {
  const res = await fetch(`${baseUrl}/api/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`join failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as JoinResponse).user;
}

/** POST /api/messages and return the stored message. */
export async function post(baseUrl: string, userId: number, body: string): Promise<ChatMessage> {
  const res = await fetch(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, body }),
  });
  if (!res.ok) throw new Error(`post failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as PostMessageResponse).message;
}
