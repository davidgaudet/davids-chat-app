import type { ErrorRequestHandler } from "express";
import type { ErrorResponse } from "@chat/shared";
import { NotFoundError, ValidationError } from "../errors.ts";

/**
 * Turns anything thrown while handling a request into a JSON error response.
 *
 * - ValidationError -> 400, and NotFoundError -> 404. Their messages were
 *   written for users, so they're sent as they are.
 * - Errors from express.json() (malformed JSON, or a body over the size
 *   limit) carry their own 4xx status.
 * - Anything else is unexpected: log it in full, and tell the client only that
 *   something went wrong, so internal details never leak.
 */
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ValidationError) return sendError(res, 400, error.message);
  if (error instanceof NotFoundError) return sendError(res, 404, error.message);
  if (isClientHttpError(error)) {
    return sendError(res, error.status, error.status === 413 ? "Request too large." : "Malformed request.");
  }

  console.error("[http] unhandled error", error);
  sendError(res, 500, "Something went wrong.");
};

function sendError(res: Parameters<ErrorRequestHandler>[2], status: number, message: string): void {
  const body: ErrorResponse = { error: message };
  res.status(status).json(body);
}

/** body-parser (used by express.json) throws errors with a 4xx `status`. */
function isClientHttpError(error: unknown): error is { status: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}
