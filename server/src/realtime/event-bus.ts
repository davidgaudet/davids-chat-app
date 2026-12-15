import type { ServerEvent } from "@chat/shared";

export type EventListener = (event: ServerEvent) => void;

/**
 * How an event reaches every server instance.
 *
 * The service publishes ("Alice posted a message"); each instance's WebSocket
 * gateway subscribes and forwards the event to the sockets connected to that
 * instance. Publishers never need to know who is connected, or where.
 *
 * In-memory version: one process, so publishing simply calls the listeners.
 * Fine for local development and tests. On Vercel the server runs as several
 * instances, each with its own memory, so a Redis pub/sub version will
 * implement this same interface (a later milestone).
 */
export interface EventBus {
  publish(event: ServerEvent): Promise<void>;
  /** Returns a function that unsubscribes. */
  subscribe(listener: EventListener): () => void;
}

export function createInMemoryEventBus(): EventBus {
  const listeners = new Set<EventListener>();

  return {
    async publish(event) {
      for (const listener of listeners) {
        try {
          listener(event);
        } catch (error) {
          // One failing listener mustn't stop the others from getting the event.
          console.error("[events] listener failed", error);
        }
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
