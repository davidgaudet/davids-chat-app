import {
  normalizeName,
  validateMessageBody,
  type ChatMessage,
  type MessagePage,
  type User,
} from "@chat/shared";
import type { MessagesRepository } from "../db/messages-repository.ts";
import type { UsersRepository } from "../db/users-repository.ts";
import { ValidationError } from "../errors.ts";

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
 * into a 400 response or an error event.
 *
 * Online status isn't here either: it comes from live connections and is
 * handled in the real-time layer (milestone 4).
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
  /** Validates and stores a message. Throws NotFoundError if the user doesn't exist. */
  postMessage(userId: number, rawBody: string): Promise<ChatMessage>;
  /** One page of history, oldest first. */
  getHistory(query?: HistoryQuery): Promise<MessagePage>;
}

export type ChatServiceDependencies = {
  users: UsersRepository;
  messages: MessagesRepository;
};

export function createChatService({ users, messages }: ChatServiceDependencies): ChatService {
  return {
    async join(rawName) {
      const name = normalizeName(rawName);
      if (!name.ok) throw new ValidationError(name.error);
      return users.findOrCreate(name.value.displayName, name.value.nameKey);
    },

    listUsers() {
      return users.listAll();
    },

    async postMessage(userId, rawBody) {
      const body = validateMessageBody(rawBody);
      if (!body.ok) throw new ValidationError(body.error);
      return messages.create(userId, body.value);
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

/** A cursor is a message id: a whole number, 0 or more. */
function checkCursor(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(`${name} must be a message id (a whole number, 0 or more).`);
  }
  return value;
}
