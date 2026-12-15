/**
 * Errors with a meaning the transport layer can act on. Anything else that is
 * thrown is unexpected, and becomes a generic 500 with the details only logged.
 */

/** The input was invalid in a way the user can fix. The message is safe to show them (HTTP 400). */
export class ValidationError extends Error {
  name = "ValidationError";
}

/** Something the request refers to doesn't exist (HTTP 404). */
export class NotFoundError extends Error {
  name = "NotFoundError";
}
