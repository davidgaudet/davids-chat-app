import { useReducer, useState } from "react";
import { ApiError, api } from "../api.ts";
import { chatReducer, initialChatState, type ChatState } from "../state/chat-state.ts";
import { useIdentity, type Identity } from "../state/identity.ts";
import { useChatSocket } from "./use-chat-socket.ts";

/** Catching up after a reconnect fetches at most this many pages before jumping to the latest. */
const MAX_CATCH_UP_PAGES = 10;
const CATCH_UP_PAGE_SIZE = 100;

export type Chat = {
  identity: Identity | null;
  state: ChatState;
  /** A message for the lobby, e.g. why the user was signed out. */
  notice: string | null;
  join(name: string): Promise<void>;
  leave(): void;
  send(body: string): Promise<void>;
  loadOlder(): Promise<void>;
  retryHistory(): void;
};

/**
 * The client's application logic: owns the state, keeps the socket connected,
 * and exposes the actions the UI can take. Components only render what this
 * returns and call its functions; none of them talk to the network.
 *
 * The sync rule: on every (re)connect, the socket is already open (so no live
 * event can be missed) before users and history are fetched over HTTP. The
 * reducer merges by id, so overlaps are harmless.
 */
export function useChat(): Chat {
  const [identity, setIdentity] = useIdentity();
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [notice, setNotice] = useState<string | null>(null);

  function signOut(reason: string | null): void {
    setIdentity(null);
    setNotice(reason);
  }

  /** The server doesn't know our user: its data was reset, so ours is stale too. */
  function handleUnknownUser(): void {
    dispatch({ type: "reset" });
    signOut("We couldn't find your user (the chat may have been reset). Please join again.");
  }

  /** Loads the user list and fills in any history we don't have yet. */
  async function sync(): Promise<void> {
    try {
      await Promise.all([
        api.listUsers().then(({ users }) => dispatch({ type: "users.loaded", users })),
        syncMessages(state.messages.at(-1)?.id),
      ]);
    } catch (error) {
      console.warn("[chat] sync failed; will retry on the next reconnect", error);
      dispatch({ type: "messages.failed" });
    }
  }

  async function syncMessages(lastSeenId: number | undefined): Promise<void> {
    if (lastSeenId === undefined) {
      dispatch({ type: "messages.loaded", page: await api.getMessages(), kind: "latest" });
      return;
    }
    // Catch up on what was missed while disconnected, oldest first.
    let after = lastSeenId;
    for (let i = 0; i < MAX_CATCH_UP_PAGES; i++) {
      const page = await api.getMessages({ after, limit: CATCH_UP_PAGE_SIZE });
      dispatch({ type: "messages.loaded", page, kind: "newer" });
      if (!page.hasMore) return;
      after = page.messages.at(-1)!.id;
    }
    // Missed too much to catch up page by page: show the latest instead.
    dispatch({ type: "messages.loaded", page: await api.getMessages(), kind: "jump" });
  }

  useChatSocket({
    userId: identity?.userId ?? null,
    onEvent: (event) => dispatch({ type: "server.event", event }),
    onStatus: (status) => dispatch({ type: "connection.changed", status }),
    onOpen: () => void sync(),
    onRejected: handleUnknownUser,
  });

  return {
    identity,
    state,
    notice,

    async join(name) {
      const { user } = await api.join(name); // errors are shown by the join form
      setNotice(null);
      setIdentity({ userId: user.id, name: user.name });
    },

    leave() {
      signOut(null);
    },

    async send(body) {
      if (!identity) return;
      try {
        const { message } = await api.postMessage(identity.userId, body);
        // Show it right away, even if the socket is reconnecting. The copy the
        // socket delivers later is merged by id, not shown twice.
        dispatch({ type: "message.sent", message });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) handleUnknownUser();
        throw error; // the composer shows the message and keeps the draft
      }
    },

    async loadOlder() {
      const oldest = state.messages[0];
      if (!oldest) return;
      const page = await api.getMessages({ before: oldest.id });
      dispatch({ type: "messages.loaded", page, kind: "older" });
    },

    retryHistory() {
      void sync();
    },
  };
}
