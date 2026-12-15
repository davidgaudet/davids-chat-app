/**
 * Code shared by the client and the server.
 *
 * Holds the one source of truth for input limits and, as the app grows, the
 * wire protocol (HTTP payloads and WebSocket events). The server enforces
 * these limits; the client uses them only to give early feedback.
 */

export const LIMITS = {
  /** Max display-name length, after trimming. */
  nameMaxLength: 32,
  /** Max message length, after trimming. */
  messageMaxLength: 2000,
} as const;

export type HealthResponse = { ok: true };
