import type { ServerEvent } from "@chat/shared";
import type { Redis } from "ioredis";
import type { EventBus, EventListener } from "./event-bus.ts";

export type RedisEventBusOptions = {
  /** A normal connection, used to PUBLISH. */
  publisher: Redis;
  /**
   * A dedicated connection for SUBSCRIBE. A connection in subscribe mode
   * can't run other commands, so it can't be shared with the publisher.
   */
  subscriber: Redis;
  channel: string;
};

/**
 * Redis pub/sub version of the event bus, for when the server runs as several
 * instances (as on Vercel).
 *
 * Every instance subscribes to one channel. `publish` sends the event to
 * Redis, and Redis delivers it to *every* subscribed instance, this one
 * included. Each instance's gateway then forwards it to its own sockets. Even
 * local delivery goes through Redis, so there's one path, and all instances
 * see events in the same order.
 *
 * Pub/sub is fire-and-forget: an instance whose subscription is briefly
 * disconnected misses what was published meanwhile (ioredis re-subscribes by
 * itself). Nothing is lost, since messages are in Postgres, but those
 * instances' clients only see the missed events after their next reconnect
 * and catch-up. Redis Streams could replay them instead; see
 * docs/DECISIONS.md.
 */
export function createRedisEventBus({ publisher, subscriber, channel }: RedisEventBusOptions): EventBus {
  const listeners = new Set<EventListener>();

  subscriber.subscribe(channel).catch((error: unknown) => {
    console.error("[events] failed to subscribe", error);
  });

  subscriber.on("message", (messageChannel: string, raw: string) => {
    if (messageChannel !== channel) return;
    let event: ServerEvent;
    try {
      event = JSON.parse(raw) as ServerEvent;
    } catch {
      console.error("[events] ignoring malformed event", raw);
      return;
    }
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error("[events] listener failed", error);
      }
    }
  });

  return {
    async publish(event) {
      await publisher.publish(channel, JSON.stringify(event));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
