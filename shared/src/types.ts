/**
 * Someone who has joined the chat at least once. Online status is deliberately
 * not part of this: it is derived from live connections, never stored.
 */
export type User = {
  id: number;
  /** Display name, as the user first typed it (cleaned up). */
  name: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
};

export type ChatMessage = {
  id: number;
  userId: number;
  authorName: string;
  body: string;
  /** ISO 8601 timestamp, assigned by the server. */
  createdAt: string;
};

/** A page of chat history, always oldest first. */
export type MessagePage = {
  messages: ChatMessage[];
  /** True when more messages exist beyond this page, in the direction of paging. */
  hasMore: boolean;
};

export type HealthResponse = {
  ok: boolean;
  database: "ok" | "unavailable";
};
