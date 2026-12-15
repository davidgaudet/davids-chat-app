import { LIMITS } from "./limits.ts";

/**
 * Clean-up and validation rules for user input, shared by both sides: the
 * server applies them as the authority, and the client applies the same rules
 * to give feedback before sending.
 *
 * They return a result instead of throwing, because invalid input is an
 * expected outcome, not a failure.
 */
export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

export type NormalizedName = {
  /** What everyone sees: whitespace trimmed and collapsed, case kept. */
  displayName: string;
  /** What identifies the user: the display name, Unicode-normalised and lowercased. */
  nameKey: string;
};

/**
 * Turns a typed name into a display name and an identity key, so that "dj",
 * "DJ" and " DJ " are the same user (spec scenario 5).
 *
 * - Whitespace: trimmed, and any inner run (spaces, tabs, newlines) becomes
 *   a single space.
 * - Case: kept for display, ignored for identity.
 * - Unicode: the key uses NFKC normalisation, so lookalike encodings of the
 *   same text match, such as full-width "ＤＪ" and "DJ".
 */
export function normalizeName(raw: string): Validated<NormalizedName> {
  const displayName = raw.normalize("NFC").replace(/\s+/g, " ").trim();

  if (!hasVisibleCharacter(displayName)) return { ok: false, error: "Enter a name." };
  if (characterCount(displayName) > LIMITS.nameMaxLength) {
    return { ok: false, error: `Names can be at most ${LIMITS.nameMaxLength} characters.` };
  }
  if (CONTROL_CHARACTER.test(displayName)) {
    return { ok: false, error: "Names can't contain control characters." };
  }

  const nameKey = displayName.normalize("NFKC").toLowerCase();
  return { ok: true, value: { displayName, nameKey } };
}

/**
 * Cleans up and checks a message body (spec scenario 6).
 *
 * - Line endings become "\n", and surrounding whitespace is trimmed. Inner
 *   line breaks are kept, so multi-line messages work.
 * - Empty, whitespace-only, or invisible-only (e.g. zero-width spaces)
 *   messages are rejected.
 * - Overlong messages are rejected, not silently truncated.
 * - Control characters other than tab and newline are rejected. Postgres
 *   refuses to store some of them (NUL), and none belong in chat.
 */
export function validateMessageBody(raw: string): Validated<string> {
  const body = raw.replace(/\r\n?/g, "\n").trim();

  if (!hasVisibleCharacter(body)) return { ok: false, error: "Message can't be empty." };
  if (characterCount(body) > LIMITS.messageMaxLength) {
    return {
      ok: false,
      error: `Messages can be at most ${LIMITS.messageMaxLength} characters.`,
    };
  }
  if (CONTROL_CHARACTER_EXCEPT_TAB_AND_NEWLINE.test(body)) {
    return { ok: false, error: "Message contains characters that can't be sent." };
  }

  return { ok: true, value: body };
}

/**
 * Length in Unicode code points, so most emoji count as 1 rather than 2
 * (JavaScript's `.length` counts UTF-16 units). Emoji built from several code
 * points, like flags, still count as more than 1.
 */
export function characterCount(text: string): number {
  return Array.from(text).length;
}

/** True if the text has at least one character that isn't whitespace or invisible formatting. */
function hasVisibleCharacter(text: string): boolean {
  return /[^\s\p{Cf}]/u.test(text);
}

const CONTROL_CHARACTER = /\p{Cc}/u;
const CONTROL_CHARACTER_EXCEPT_TAB_AND_NEWLINE = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/;
