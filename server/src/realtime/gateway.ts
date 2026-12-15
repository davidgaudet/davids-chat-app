import { randomUUID } from "node:crypto";
import type http from "node:http";
import { WS_CLOSE, WS_PATH, type ServerEvent } from "@chat/shared";
import { WebSocket, WebSocketServer } from "ws";
import { parseId } from "../ids.ts";
import type { ChatService } from "../services/chat-service.ts";
import type { EventBus } from "./event-bus.ts";
import type { Presence } from "./presence.ts";

/**
 * The WebSocket gateway: the last hop of fan-out.
 *
 * It keeps a registry of the sockets connected to *this* server instance and
 * subscribes to the event bus. Every published event is serialised once and
 * written to each of those sockets. So a message travels:
 *
 *   POST /api/messages -> ChatService stores it -> EventBus.publish
 *     -> each instance's gateway -> every socket on that instance -> browsers
 *
 * It also feeds presence:
 * - a socket opened with `?userId=` counts as that user connecting, and its
 *   close counts as disconnecting;
 * - a heartbeat pings every socket regularly and terminates any that didn't
 *   answer the previous ping. A connection can die without a clean close
 *   (laptop lid shut, Wi-Fi gone), and the server would otherwise never find
 *   out (spec scenario 3).
 */
export type GatewayOptions = {
  server: http.Server;
  chat: ChatService;
  presence: Presence;
  events: EventBus;
  /** How often to ping each socket. A dead one is noticed within two intervals. */
  heartbeatIntervalMs: number;
};

export type Gateway = {
  /** Disconnects every socket and stops the heartbeat. */
  close(): void;
};

type Connection = {
  id: string;
  /** Set once the user is verified; null for watch-only (lobby) sockets. */
  userId: number | null;
  /**
   * Settles when presence has recorded this connection. Disconnecting waits
   * for it: with Redis, `connect` is asynchronous, and a disconnect that
   * overtook it would leave a ghost connection behind.
   */
  presenceRecorded: Promise<void> | null;
  /** Did the socket answer the last ping? */
  isAlive: boolean;
};

/** Clients never send anything, so anything big is misuse. */
const MAX_INCOMING_BYTES = 1024;

/**
 * A socket whose unsent data passes this is too slow to keep up (or gone).
 * It is cut off, rather than buffering without limit; on reconnecting it will
 * catch up from history.
 */
const MAX_BUFFERED_BYTES = 1024 * 1024;

export function attachGateway({
  server,
  chat,
  presence,
  events,
  heartbeatIntervalMs,
}: GatewayOptions): Gateway {
  const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: MAX_INCOMING_BYTES });
  const connections = new Map<WebSocket, Connection>();

  // Fan-out: forward every event to every socket on this instance.
  const unsubscribe = events.subscribe((event: ServerEvent) => {
    const data = JSON.stringify(event); // serialise once, not once per socket
    for (const socket of connections.keys()) send(socket, data);
  });

  wss.on("connection", (socket, request) => {
    const requestedUserId = parseUserId(request.url);
    if (requestedUserId === "invalid") {
      socket.close(WS_CLOSE.invalidUserId, "userId must be a positive whole number");
      return;
    }

    // Register before any `await`, so this socket gets every event from now on.
    const connection: Connection = {
      id: randomUUID(),
      userId: null,
      presenceRecorded: null,
      isAlive: true,
    };
    connections.set(socket, connection);

    socket.on("pong", () => {
      connection.isAlive = true;
    });
    socket.on("close", () => {
      connections.delete(socket);
      const { userId, presenceRecorded } = connection;
      if (userId === null || !presenceRecorded) return;
      presenceRecorded
        .then(() => presence.disconnect(userId, connection.id))
        .catch((error: unknown) => console.error("[ws] presence disconnect failed", error));
    });
    socket.on("error", (error) => console.error("[ws] socket error", error));
    // Clients don't send messages; anything that arrives is ignored.

    void identifyAndGreet(socket, connection, requestedUserId).catch((error: unknown) => {
      console.error("[ws] failed to set up connection", error);
      socket.close(1011, "Server error"); // 1011: unexpected server condition
    });
  });

  /** Verifies the user (if any), marks them online, then sends who's online. */
  async function identifyAndGreet(
    socket: WebSocket,
    connection: Connection,
    userId: number | null,
  ): Promise<void> {
    if (userId !== null) {
      const user = await chat.getUser(userId);
      if (!user) {
        socket.close(WS_CLOSE.unknownUser, "Unknown user");
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return; // closed while we were checking
      connection.userId = userId;
      connection.presenceRecorded = presence.connect(userId, connection.id);
      await connection.presenceRecorded;
    }
    const snapshot: ServerEvent = {
      type: "presence.snapshot",
      onlineUserIds: await presence.onlineUserIds(),
    };
    send(socket, JSON.stringify(snapshot));
  }

  const heartbeat = setInterval(() => {
    for (const [socket, connection] of connections) {
      if (!connection.isAlive) {
        // No pong since the last ping: treat the connection as dead. terminate()
        // fires "close", which runs the usual cleanup and presence update.
        socket.terminate();
        continue;
      }
      connection.isAlive = false;
      socket.ping();
    }
  }, heartbeatIntervalMs);
  heartbeat.unref();

  return {
    close() {
      clearInterval(heartbeat);
      unsubscribe();
      for (const socket of connections.keys()) socket.terminate();
      wss.close();
    },
  };
}

function send(socket: WebSocket, data: string): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    socket.terminate();
    return;
  }
  socket.send(data);
}

/** `?userId=` from the connection URL: an id, null if absent, or "invalid". */
function parseUserId(url: string | undefined): number | null | "invalid" {
  const raw = new URL(url ?? "", "http://localhost").searchParams.get("userId");
  if (raw === null) return null;
  return parseId(raw) ?? "invalid";
}
