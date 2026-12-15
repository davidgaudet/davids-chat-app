import { useEffect, useEffectEvent } from "react";
import { WS_CLOSE, WS_PATH, type ServerEvent } from "@chat/shared";
import type { ConnectionStatus } from "../state/chat-state.ts";

export type ChatSocketOptions = {
  /** Who to connect as, or null to only watch (the lobby). */
  userId: number | null;
  onEvent(event: ServerEvent): void;
  onStatus(status: ConnectionStatus): void;
  /** Called after every successful connect or reconnect: time to catch up. */
  onOpen(): void;
  /** The server refused this user id (e.g. the user no longer exists). */
  onRejected(): void;
};

/**
 * Keeps one WebSocket open for as long as the component is mounted, and
 * reconnects whenever it drops. Drops happen all the time: the network blips,
 * the server restarts or redeploys (spec scenario 7), and Vercel ends every
 * connection at its function time limit.
 *
 * Reconnects back off exponentially (0.5 s, 1 s, 2 s … up to 15 s), with
 * random jitter. After a server restart every client reconnects at once;
 * jitter spreads them out instead of having them all arrive in the same
 * instant. The first retry comes well inside the server's 5-second grace
 * period, so a quick reconnect never shows the user as offline.
 *
 * Changing `userId` (joining or leaving) closes the socket and opens a new
 * one as the new identity.
 */
export function useChatSocket(options: ChatSocketOptions): void {
  // Effect events always call the latest callbacks without the effect
  // re-running, so new callbacks on each render don't reconnect the socket.
  const onEvent = useEffectEvent(options.onEvent);
  const onStatus = useEffectEvent(options.onStatus);
  const onOpen = useEffectEvent(options.onOpen);
  const onRejected = useEffectEvent(options.onRejected);

  const { userId } = options;

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failedAttempts = 0;
    let stopped = false;

    function connect(): void {
      clearTimeout(retryTimer);
      onStatus(failedAttempts === 0 ? "connecting" : "reconnecting");

      const ws = new WebSocket(socketUrl(userId));
      socket = ws;

      ws.onopen = () => {
        failedAttempts = 0;
        onStatus("open");
        onOpen();
      };
      ws.onmessage = (message) => {
        onEvent(JSON.parse(message.data as string) as ServerEvent);
      };
      ws.onclose = (close) => {
        if (stopped || socket !== ws) return; // we closed it ourselves
        if (close.code === WS_CLOSE.unknownUser || close.code === WS_CLOSE.invalidUserId) {
          onRejected(); // reconnecting won't help; the identity is bad
          return;
        }
        failedAttempts += 1;
        onStatus("reconnecting");
        retryTimer = setTimeout(connect, backoffDelay(failedAttempts));
      };
      // An error is always followed by a close, which handles reconnecting.
    }

    // When the browser regains network (e.g. Wi-Fi came back), retry at once
    // instead of waiting out the backoff.
    function onBrowserOnline(): void {
      if (socket?.readyState === WebSocket.CLOSED) connect();
    }

    window.addEventListener("online", onBrowserOnline);
    // Connect on the next tick, not right away. In development, React's
    // StrictMode mounts every component twice (mount, unmount, mount) to flush
    // out bugs. Connecting immediately would open a socket only to close it
    // mid-handshake, which Vite's dev proxy logs as EPIPE errors (and the
    // server sees as a pointless connection). Deferring lets the throwaway
    // mount cancel the timer before any socket exists.
    retryTimer = setTimeout(connect, 0);

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("online", onBrowserOnline);
      socket?.close();
    };
  }, [userId]);
}

/** Exponential backoff with jitter: a random delay between half and all of 0.5 s × 2^(n-1), capped at 15 s. */
function backoffDelay(failedAttempts: number): number {
  const ceiling = Math.min(15_000, 500 * 2 ** (failedAttempts - 1));
  return ceiling / 2 + Math.random() * (ceiling / 2);
}

/** ws://… or wss://… on the page's own host, so it works locally and on Vercel. */
function socketUrl(userId: number | null): string {
  const url = new URL(WS_PATH, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (userId !== null) url.searchParams.set("userId", String(userId));
  return url.toString();
}
