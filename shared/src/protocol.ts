import type { ChatMessage, User } from "./types.ts";

/**
 * The wire protocol. Actions go over HTTP; live updates come back over one
 * WebSocket per browser tab.
 *
 * HTTP (JSON bodies; errors are `ErrorResponse` with a 4xx/5xx status):
 *   POST /api/join       JoinRequest        -> JoinResponse
 *   GET  /api/users                         -> UsersResponse
 *   POST /api/messages   PostMessageRequest -> PostMessageResponse (201)
 *   GET  /api/messages?before=|after=&limit= -> MessagePage
 */

export type JoinRequest = { name: string };
export type JoinResponse = { user: User; created: boolean };

export type UsersResponse = { users: User[] };

export type PostMessageRequest = { userId: number; body: string };
export type PostMessageResponse = { message: ChatMessage };

export type ErrorResponse = { error: string };

/**
 * WebSocket: connect to WS_PATH. Add `?userId=<id>` to count as that user
 * being online. Leave it off to only watch, as the lobby does before joining.
 * The server only pushes; clients never send anything over the socket.
 */
export const WS_PATH = "/api/ws";

/** Every event the server pushes over the WebSocket. */
export type ServerEvent =
  /** Sent once, right after connecting: who is online now. */
  | { type: "presence.snapshot"; onlineUserIds: number[] }
  /** Someone came online (first connection) or went offline (last one closed). */
  | { type: "presence.changed"; userId: number; online: boolean }
  /** Someone joined for the very first time. */
  | { type: "user.created"; user: User }
  /** Someone posted a message. */
  | { type: "message.created"; message: ChatMessage };

/**
 * Close codes the server uses when it rejects a connection. 4000–4999 is the
 * range the WebSocket spec reserves for applications.
 */
export const WS_CLOSE = {
  /** `userId` in the URL isn't a valid id. */
  invalidUserId: 4400,
  /** No user has that id (e.g. the database was reset). Join again. */
  unknownUser: 4404,
} as const;
