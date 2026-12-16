import type { ChatMessage, MessagePage, ServerEvent, User } from "@chat/shared";
import { describe, expect, it } from "vitest";
import {
  chatReducer,
  initialChatState,
  sortUsersForDisplay,
  type ChatAction,
  type ChatState,
} from "./chat-state.ts";

const user = (id: number, name: string): User => ({ id, name, createdAt: "2026-12-15T12:00:00.000Z" });
const message = (id: number, body = `m${id}`): ChatMessage => ({
  id,
  userId: 1,
  authorName: "Alice",
  body,
  createdAt: "2026-12-15T12:00:00.000Z",
});
const page = (ids: number[], hasMore = false): MessagePage => ({ messages: ids.map((id) => message(id)), hasMore });
const event = (e: ServerEvent): ChatAction => ({ type: "server.event", event: e });

const run = (actions: ChatAction[], state: ChatState = initialChatState) => actions.reduce(chatReducer, state);
const ids = (state: ChatState) => state.messages.map((m) => m.id);

describe("messages", () => {
  it("ends up the same whether history or live events arrive first", () => {
    const history: ChatAction = { type: "messages.loaded", page: page([1, 2, 3]), kind: "latest" };
    const live: ChatAction = event({ type: "message.created", message: message(4) });

    expect(ids(run([history, live]))).toEqual([1, 2, 3, 4]);
    expect(ids(run([live, history]))).toEqual([1, 2, 3, 4]);
  });

  it("shows the sender's own message once, though it arrives by POST response and by socket", () => {
    const sent: ChatAction = { type: "message.sent", message: message(7) };
    const echoed = event({ type: "message.created", message: message(7) });

    expect(ids(run([sent, echoed]))).toEqual([7]);
    expect(ids(run([echoed, sent]))).toEqual([7]);
  });

  it("puts older pages in front and tracks whether there is more history", () => {
    const state = run([
      { type: "messages.loaded", page: page([11, 12], true), kind: "latest" },
      { type: "messages.loaded", page: page([9, 10], false), kind: "older" },
    ]);

    expect(ids(state)).toEqual([9, 10, 11, 12]);
    expect(state.hasOlderMessages).toBe(false);
  });

  // Catching up after a reconnect (scenario 7) must not change whether older history exists.
  it("catches up on missed messages without touching the 'older history' flag", () => {
    const state = run([
      { type: "messages.loaded", page: page([5, 6], true), kind: "latest" },
      { type: "messages.loaded", page: page([7, 8], false), kind: "newer" },
    ]);

    expect(ids(state)).toEqual([5, 6, 7, 8]);
    expect(state.hasOlderMessages).toBe(true);
  });

  it("on a jump to the latest page, drops the stale messages before it", () => {
    const state = run([
      { type: "messages.loaded", page: page([1, 2]), kind: "latest" },
      event({ type: "message.created", message: message(500) }), // arrived during the jump
      { type: "messages.loaded", page: page([400, 401], true), kind: "jump" },
    ]);

    expect(ids(state)).toEqual([400, 401, 500]);
    expect(state.hasOlderMessages).toBe(true);
  });

  it("reports a failed first load, but not a failure after history is showing", () => {
    expect(run([{ type: "messages.failed" }]).historyStatus).toBe("error");

    const loaded = run([{ type: "messages.loaded", page: page([1]), kind: "latest" }]);
    expect(chatReducer(loaded, { type: "messages.failed" }).historyStatus).toBe("loaded");
  });
});

describe("presence", () => {
  it("replaces the online set on a snapshot and patches it on changes", () => {
    const state = run([
      event({ type: "presence.snapshot", onlineUserIds: [1, 2] }),
      event({ type: "presence.changed", userId: 3, online: true }),
      event({ type: "presence.changed", userId: 1, online: false }),
    ]);
    expect([...state.onlineUserIds].sort()).toEqual([2, 3]);

    // A reconnect (e.g. after a server restart) brings a fresh snapshot.
    const afterReconnect = chatReducer(state, event({ type: "presence.snapshot", onlineUserIds: [] }));
    expect(afterReconnect.onlineUserIds.size).toBe(0);
  });
});

describe("users", () => {
  it("merges the HTTP user list with live user.created events, by id", () => {
    const state = run([
      event({ type: "user.created", user: user(2, "Bob") }),
      { type: "users.loaded", users: [user(1, "Alice"), user(2, "Bob")] },
    ]);

    expect(Object.values(state.usersById).map((u) => u.name)).toEqual(["Alice", "Bob"]);
    expect(state.usersLoaded).toBe(true);
  });

  it("sorts online users first, then by name ignoring case", () => {
    const users = [user(1, "carol"), user(2, "Bob"), user(3, "alice"), user(4, "Dave")];

    const sorted = sortUsersForDisplay(users, new Set([4, 1]));

    expect(sorted.map((u) => u.name)).toEqual(["carol", "Dave", "alice", "Bob"]);
  });
});

describe("reset", () => {
  it("forgets all server data but keeps the connection status", () => {
    const state = run([
      { type: "users.loaded", users: [user(1, "Alice")] },
      { type: "messages.loaded", page: page([1, 2], true), kind: "latest" },
      event({ type: "presence.snapshot", onlineUserIds: [1] }),
      { type: "connection.changed", status: "open" },
      { type: "reset" },
    ]);

    expect(state).toEqual({ ...initialChatState, connection: "open" });
  });
});
