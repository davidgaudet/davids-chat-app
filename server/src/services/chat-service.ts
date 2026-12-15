import {
  normalizeName,
  validateMessageBody,
  type ChatMessage,
  type MessagePage,
  type ServerEvent,
  type User,
} from "@chat/shared";
import type { MessagesRepository } from "../db/messages-repository.ts";
import type { UsersRepository } from "../db/users-repository.ts";
import { ValidationError } from "../errors.ts";
import { MAX_ID } from "../ids.ts";
import type { EventBus } from "../realtime/event-bus.ts";

/** History page sizes: what a client gets by default, and the most it can ask for. */
export const HISTORY_PAGE_SIZE = { default: 50, max: 100 } as const;

/**
 * Which page of history to read. With neither cursor, the latest messages.
 * - `before`: the messages before this id (scrolling back).
 * - `after`: the messages after this id (catching up after a reconnect).
 */
export type HistoryQuery = { before?: number; after?: number; limit?: number };

/**
 * The application logic: what joining, posting and reading history mean.
 *
 * It doesn't know how requests arrive (HTTP or WebSocket) or how data is
 * stored (it only sees the repositories' interfaces). It throws
 * ValidationError for input the user can fix; the transport layer turns that
 * into a 400 response.
 *
 * Changes everyone should see live are published on the event bus after
 * they're stored: a new message, or a user joining for the first time. The
 * service doesn't know who is connected; the real-time gateway takes it from
 * there.
 *
 * Online status isn't here: it comes from live connections, in the real-time
 * layer.
 */
export interface ChatService {
  /**
   * Joins by name with no password. A new name creates a user; a known name
   * (ignoring case and whitespace) rejoins as that user, keeping the display
   * name they first chose.
   */
  join(rawName: string): Promise<{ user: User; created: boolean }>;
  /** Every user who has ever joined. */
  listUsers(): Promise<User[]>;
  /** The user with this id, or null. */
  getUser(userId: number): Promise<User | null>;
  /**
   * Validates, stores and announces a message. Throws NotFoundError if the
   * user doesn't exist.
   */
  postMessage(userId: number, rawBody: string): Promise<ChatMessage>;
  /** One page of history, oldest first. */
  getHistory(query?: HistoryQuery): Promise<MessagePage>;
}

export type ChatServiceDependencies = {
  users: UsersRepository;
  messages: MessagesRepository;
  events: EventBus;
};

export function createChatService({
  users,
  messages,
  events,
}: ChatServiceDependencies): ChatService {
  /**
   * Publishing happens after the change is stored, and doesn't hold up the
   * request: the change is already saved, so a slow or failing event bus
   * (e.g. Redis reconnecting) mustn't delay or fail it. Clients pick up
   * anything they missed when they next load or catch up on history.
   */
  function announce(event: ServerEvent): void {
    events.publish(event).catch((error: unknown) => {
      console.error(`[chat] failed to publish ${event.type}`, error);
    });
  }

  return {
    async join(rawName) {
      const name = normalizeName(rawName);
      if (!name.ok) throw new ValidationError(name.error);
      const result = await users.findOrCreate(name.value.displayName, name.value.nameKey);
      if (result.created) announce({ type: "user.created", user: result.user });
      return result;
    },

    listUsers() {
      return users.listAll();
    },

    getUser(userId) {
      return users.findById(userId);
    },

    async postMessage(userId, rawBody) {
      const body = validateMessageBody(rawBody);
      if (!body.ok) throw new ValidationError(body.error);
      const message = await messages.create(userId, body.value);
      announce({ type: "message.created", message });
      return message;
    },

    async getHistory(query = {}) {
      const { before, after } = query;
      const limit = query.limit ?? HISTORY_PAGE_SIZE.default;

      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new ValidationError("limit must be a whole number of at least 1.");
      }
      if (before !== undefined && after !== undefined) {
        throw new ValidationError("Use either before or after, not both.");
      }
      // Asking for more than the max isn't an error; you just get the max.
      const pageSize = Math.min(limit, HISTORY_PAGE_SIZE.max);

      if (before !== undefined) return messages.listBefore(checkCursor(before, "before"), pageSize);
      if (after !== undefined) return messages.listAfter(checkCursor(after, "after"), pageSize);
      return messages.listLatest(pageSize);
    },
  };
}

/** A cursor is a message id, or 0 for "from the very start". */
function checkCursor(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_ID) {
    throw new ValidationError(`${name} must be a message id (a whole number, 0 or more).`);
  }
  return value;
}
