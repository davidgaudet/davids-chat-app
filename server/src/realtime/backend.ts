import { Redis } from "ioredis";
import { createInMemoryEventBus, type EventBus } from "./event-bus.ts";
import { createInMemoryPresence, type Presence } from "./presence.ts";
import { createRedisEventBus } from "./redis-event-bus.ts";
import { createRedisPresence, type RedisPresenceOptions } from "./redis-presence.ts";

/**
 * The shared real-time state one server instance works with: how events fan
 * out, and who is online. Two interchangeable versions:
 *
 * - in-memory: correct for a single server process (local development, tests).
 * - Redis: correct for any number of instances (Vercel), because every
 *   instance shares the same channel and the same presence data.
 *
 * The rest of the server can't tell which one it has.
 */
export type RealtimeBackend = {
  kind: "in-memory" | "redis";
  events: EventBus;
  presence: Presence;
  close(): Promise<void>;
};

export function createInMemoryBackend({ offlineGraceMs }: { offlineGraceMs: number }): RealtimeBackend {
  const events = createInMemoryEventBus();
  const presence = createInMemoryPresence({ events, offlineGraceMs });
  return {
    kind: "in-memory",
    events,
    presence,
    async close() {
      await presence.close();
    },
  };
}

export type RedisBackendOptions = {
  url: string;
  /** Namespaces every key and the channel, so several apps (or test runs) can share one Redis. */
  keyPrefix: string;
  offlineGraceMs: number;
  /** Overrides for presence timings (tests use milliseconds). */
  presenceTiming?: Pick<RedisPresenceOptions, "refreshIntervalMs" | "connectionTtlMs" | "sweepIntervalMs">;
};

export function createRedisBackend({
  url,
  keyPrefix,
  offlineGraceMs,
  presenceTiming,
}: RedisBackendOptions): RealtimeBackend {
  // Two connections, because one in subscribe mode can't run other commands.
  const commands = new Redis(url, { maxRetriesPerRequest: 3 });
  const subscriber = new Redis(url, { maxRetriesPerRequest: null });
  for (const [name, client] of [["commands", commands], ["subscriber", subscriber]] as const) {
    // Without a listener, ioredis treats connection errors as unhandled.
    // It reconnects (and re-subscribes) by itself.
    client.on("error", (error: Error) => console.error(`[redis:${name}] ${error.message}`));
  }

  const events = createRedisEventBus({ publisher: commands, subscriber, channel: `${keyPrefix}events` });
  const presence = createRedisPresence({ redis: commands, events, keyPrefix, offlineGraceMs, ...presenceTiming });

  let closed = false;
  return {
    kind: "redis",
    events,
    presence,
    async close() {
      if (closed) return;
      closed = true;
      await presence.close();
      await Promise.allSettled([commands.quit(), subscriber.quit()]);
    },
  };
}

/** Redis when a URL is configured (as on Vercel), otherwise in-memory. */
export function createRealtimeBackend(options: {
  redis: { url: string; keyPrefix: string } | null;
  offlineGraceMs: number;
}): RealtimeBackend {
  return options.redis
    ? createRedisBackend({ ...options.redis, offlineGraceMs: options.offlineGraceMs })
    : createInMemoryBackend({ offlineGraceMs: options.offlineGraceMs });
}
