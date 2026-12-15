/**
 * Ids are Postgres INTEGERs: 1 to 2,147,483,647. A number outside that range
 * can't be a real id, and passing it to Postgres would cause an "out of range"
 * error (a 500) instead of a clean 400 or "not found". So every id from
 * outside, whether from a URL, a query string or a JSON body, is checked here
 * first.
 */
export const MAX_ID = 2_147_483_647;

export function isId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= MAX_ID;
}

/** Parses a decimal id from text (a URL or query parameter); null if it isn't one. */
export function parseId(text: string): number | null {
  if (!/^\d{1,10}$/.test(text)) return null;
  const value = Number(text);
  return isId(value) ? value : null;
}
