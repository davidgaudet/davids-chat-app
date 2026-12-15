import type { EventBus } from "./event-bus.ts";

/**
 * Who is online, derived from open connections and never stored.
 *
 * - A user is online while they have at least one open connection, so two
 *   tabs, or a phone and a laptop, count once. Closing one of them changes
 *   nothing (spec scenario 1).
 * - When a user's last connection closes, they stay online for a short grace
 *   period before "offline" is announced. A page refresh closes and reopens
 *   the connection within moments, so without the grace period everyone would
 *   see the user flicker offline and back (scenario 2). Vercel also closes
 *   WebSockets at the function's time limit, and the client's quick reconnect
 *   is covered the same way.
 * - A connection that dies without closing cleanly (laptop lid closed, network
 *   lost) is detected by the gateway's heartbeat, which then calls
 *   `disconnect` like any other close (scenario 3).
 *
 * Changes are published as `presence.changed` events, only on transitions:
 * the first connection (online) and the end of the grace period (offline).
 *
 * In-memory version: correct for a single server process. With several
 * instances, a Redis version will implement this interface (a later
 * milestone).
 */
export interface Presence {
  connect(userId: number, connectionId: string): Promise<void>;
  disconnect(userId: number, connectionId: string): Promise<void>;
  onlineUserIds(): Promise<number[]>;
  /**
   * On shutdown: stops timers and releases this instance's connections.
   * Afterwards, connect and disconnect calls are ignored (sockets closing
   * during shutdown report in late).
   */
  close(): Promise<void>;
}

export type PresenceOptions = {
  events: EventBus;
  /** How long a user with no connections still counts as online. */
  offlineGraceMs: number;
};

export function createInMemoryPresence({ events, offlineGraceMs }: PresenceOptions): Presence {
  /** userId -> ids of that user's open connections. */
  const connections = new Map<number, Set<string>>();
  /** Users currently shown as online, including any in their grace period. */
  const online = new Set<number>();
  /** userId -> timer that will announce them offline. */
  const offlineTimers = new Map<number, NodeJS.Timeout>();
  let closed = false;

  function cancelOfflineTimer(userId: number): void {
    clearTimeout(offlineTimers.get(userId));
    offlineTimers.delete(userId);
  }

  return {
    async connect(userId, connectionId) {
      if (closed) return;
      cancelOfflineTimer(userId); // back within the grace period: never went offline

      let userConnections = connections.get(userId);
      if (!userConnections) {
        userConnections = new Set();
        connections.set(userId, userConnections);
      }
      userConnections.add(connectionId);

      if (!online.has(userId)) {
        online.add(userId);
        await events.publish({ type: "presence.changed", userId, online: true });
      }
    },

    async disconnect(userId, connectionId) {
      if (closed) return;
      const userConnections = connections.get(userId);
      if (!userConnections?.delete(connectionId)) return; // not a connection we know
      if (userConnections.size > 0) return; // still connected elsewhere, e.g. another tab
      connections.delete(userId);

      const timer = setTimeout(() => {
        offlineTimers.delete(userId);
        if (connections.has(userId)) return; // reconnected in the meantime
        online.delete(userId);
        void events.publish({ type: "presence.changed", userId, online: false });
      }, offlineGraceMs);
      timer.unref(); // a pending announcement shouldn't keep the process alive
      offlineTimers.set(userId, timer);
    },

    async onlineUserIds() {
      return [...online];
    },

    async close() {
      closed = true;
      for (const timer of offlineTimers.values()) clearTimeout(timer);
      offlineTimers.clear();
    },
  };
}
