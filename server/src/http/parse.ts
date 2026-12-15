import { ValidationError } from "../errors.ts";
import { isId } from "../ids.ts";

/**
 * Checks the *shape* of request input: is this field a string, is that one an
 * id. What makes a name or message valid is the service's job; these only
 * make sure the service is handed the types it expects.
 */

export function stringField(body: unknown, field: string): string {
  const value = fieldOf(body, field);
  if (typeof value !== "string") throw new ValidationError(`"${field}" must be a string.`);
  return value;
}

export function idField(body: unknown, field: string): number {
  const value = fieldOf(body, field);
  if (!isId(value)) throw new ValidationError(`"${field}" must be a valid id.`);
  return value;
}

/** An optional whole-number query parameter, e.g. `?limit=20`. */
export function optionalIntegerParam(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new ValidationError(`"${name}" must be a whole number.`);
  }
  return Number(value);
}

function fieldOf(body: unknown, field: string): unknown {
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>)[field] : undefined;
}
