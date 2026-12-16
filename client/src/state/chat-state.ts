import type { ChatMessage, MessagePage, ServerEvent, User } from "@chat/shared";

/**
 * Everything the UI shows, and the one function (the reducer) that changes it.
 *
 * Data arrives from two places, HTTP responses and WebSocket events, in any
 * order, and sometimes twice: the sender gets their own message from the POST
 * response and from the socket. So the reducer *merges* rather than appends.
 * Users and messages are keyed by id; messages are kept sorted by id with no
 * duplicates. Applying the same data twice, or in a different order, gives
 * the same state. That is what lets the client open the socket first and fetch
 * history second without missing or doubling anything.
 */

export type ConnectionStatus = "connecting" | "open" | "reconnecting";
export type HistoryStatus = "loading" | "loaded" | "error";

export type ChatState = {
  usersById: Record<number, User>;
  /** False until the user list has loaded once, so "nobody has joined" isn't shown while loading. */
  usersLoaded: boolean;
  onlineUserIds: ReadonlySet<number>;
  /** Sorted by id (oldest first), no duplicates. */
  messages: ChatMessage[];
  /** Whether older messages exist on the server beyond the oldest one loaded. */
  hasOlderMessages: boolean;
  historyStatus: HistoryStatus;
  connection: ConnectionStatus;
};

export const initialChatState: ChatState = {
  usersById: {},
  usersLoaded: false,
  onlineUserIds: new Set(),
  messages: [],
  hasOlderMessages: false,
  historyStatus: "loading",
  connection: "connecting",
};

/**
 * How a page of history relates to what's already loaded:
 * - "latest": the newest page, loaded on first connect.
 * - "older": the page before the oldest loaded message ("Load older").
 * - "newer": messages missed while disconnected (catching up).
 * - "jump": missed too many to catch up; show the newest page and drop the
 *   older ones, which can be loaded again on demand.
 */
export type PageKind = "latest" | "older" | "newer" | "jump";

export type ChatAction =
  | { type: "server.event"; event: ServerEvent }
  | { type: "users.loaded"; users: User[] }
  | { type: "messages.loaded"; page: MessagePage; kind: PageKind }
  | { type: "messages.failed" }
  | { type: "message.sent"; message: ChatMessage }
  | { type: "connection.changed"; status: ConnectionStatus }
  /** Forget all server data, e.g. when the server no longer knows our user (database reset). */
  | { type: "reset" };

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "server.event":
      return applyServerEvent(state, action.event);

    case "users.loaded":
      return { ...state, usersById: mergeUsers(state.usersById, action.users), usersLoaded: true };

    case "messages.loaded": {
      const { page, kind } = action;
      const kept =
        kind === "jump"
          ? state.messages.filter((m) => m.id >= (page.messages[0]?.id ?? Infinity))
          : state.messages;
      return {
        ...state,
        messages: mergeMessages(kept, page.messages),
        // A "newer" page says nothing about older history; every other kind does.
        hasOlderMessages: kind === "newer" ? state.hasOlderMessages : page.hasMore,
        historyStatus: "loaded",
      };
    }

    case "messages.failed":
      return state.historyStatus === "loaded" ? state : { ...state, historyStatus: "error" };

    case "message.sent":
      return { ...state, messages: mergeMessages(state.messages, [action.message]) };

    case "connection.changed":
      return { ...state, connection: action.status };

    case "reset":
      // Merging assumes the server never deletes anything. A server that has
      // forgotten our user has lost its data, so start again from scratch.
      return { ...initialChatState, connection: state.connection };
  }
}

function applyServerEvent(state: ChatState, event: ServerEvent): ChatState {
  switch (event.type) {
    case "presence.snapshot":
      // Sent on every (re)connect, and it's the truth: replace, don't merge.
      // After a server restart this is what clears out stale online users.
      return { ...state, onlineUserIds: new Set(event.onlineUserIds) };

    case "presence.changed": {
      const onlineUserIds = new Set(state.onlineUserIds);
      if (event.online) onlineUserIds.add(event.userId);
      else onlineUserIds.delete(event.userId);
      return { ...state, onlineUserIds };
    }

    case "user.created":
      return { ...state, usersById: mergeUsers(state.usersById, [event.user]) };

    case "message.created":
      return { ...state, messages: mergeMessages(state.messages, [event.message]) };
  }
}

function mergeUsers(existing: Record<number, User>, incoming: User[]): Record<number, User> {
  const merged = { ...existing };
  for (const user of incoming) merged[user.id] = user;
  return merged;
}

/** Union by id, sorted by id. Fast path for the common case: one new message at the end. */
export function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const last = existing.at(-1);
  if (incoming.length === 1 && (!last || incoming[0]!.id > last.id)) {
    return [...existing, incoming[0]!];
  }
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** Users for display: online first, then alphabetical (ignoring case). */
export function sortUsersForDisplay(users: User[], onlineUserIds: ReadonlySet<number>): User[] {
  return [...users].sort((a, b) => {
    const onlineFirst = Number(onlineUserIds.has(b.id)) - Number(onlineUserIds.has(a.id));
    return onlineFirst || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
}
