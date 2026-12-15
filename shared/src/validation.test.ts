import { describe, expect, it } from "vitest";
import { LIMITS } from "./limits.ts";
import { characterCount, normalizeName, validateMessageBody } from "./validation.ts";

/** Unwraps a successful result, failing the test with the error otherwise. */
function valueOf<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result.value;
}

describe("normalizeName", () => {
  // Spec scenario 5.
  it('gives "dj", "DJ" and " DJ " the same identity key', () => {
    const keys = ["dj", "DJ", " DJ "].map((name) => valueOf(normalizeName(name)).nameKey);

    expect(new Set(keys)).toEqual(new Set(["dj"]));
  });

  it("keeps the typed case for display, minus surrounding whitespace", () => {
    expect(valueOf(normalizeName("  DJ  ")).displayName).toBe("DJ");
  });

  it("collapses inner whitespace, including tabs and newlines, to single spaces", () => {
    expect(valueOf(normalizeName("Mary \t\n  Jane"))).toEqual({
      displayName: "Mary Jane",
      nameKey: "mary jane",
    });
  });

  it("matches lookalike Unicode encodings of the same name", () => {
    // Full-width letters, as typed with some East Asian keyboard layouts.
    expect(valueOf(normalizeName("ＤＪ")).nameKey).toBe("dj");
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "   \t "],
    ["invisible only (zero-width space)", "​"],
  ])("rejects a name that is %s", (_label, name) => {
    expect(normalizeName(name)).toEqual({ ok: false, error: "Enter a name." });
  });

  it("accepts a name of exactly the maximum length and rejects one character more", () => {
    const longest = "a".repeat(LIMITS.nameMaxLength);

    expect(normalizeName(longest).ok).toBe(true);
    expect(normalizeName(`${longest}a`).ok).toBe(false);
  });

  it("rejects control characters", () => {
    expect(normalizeName("DJ\u0007").ok).toBe(false);
  });
});

describe("validateMessageBody", () => {
  // Spec scenario 6: empty or whitespace-only messages.
  it.each([
    ["empty", ""],
    ["whitespace only", "  \n\t  "],
    ["invisible only (zero-width spaces)", "​​"],
  ])("rejects a message that is %s", (_label, body) => {
    expect(validateMessageBody(body)).toEqual({ ok: false, error: "Message can't be empty." });
  });

  it("trims surrounding whitespace but keeps inner line breaks", () => {
    expect(valueOf(validateMessageBody("  line one\nline two  \n"))).toBe("line one\nline two");
  });

  it("normalises Windows and old Mac line endings to \\n", () => {
    expect(valueOf(validateMessageBody("a\r\nb\rc"))).toBe("a\nb\nc");
  });

  // Spec scenario 6: extremely long messages are rejected, not truncated.
  it("accepts a message of exactly the maximum length and rejects one character more", () => {
    const longest = "a".repeat(LIMITS.messageMaxLength);

    expect(validateMessageBody(longest).ok).toBe(true);
    expect(validateMessageBody(`${longest}a`)).toEqual({
      ok: false,
      error: `Messages can be at most ${LIMITS.messageMaxLength} characters.`,
    });
  });

  it("measures length in characters, so emoji aren't double-counted", () => {
    const emojiAtLimit = "😀".repeat(LIMITS.messageMaxLength);

    expect(emojiAtLimit.length).toBe(LIMITS.messageMaxLength * 2); // UTF-16 units
    expect(characterCount(emojiAtLimit)).toBe(LIMITS.messageMaxLength);
    expect(validateMessageBody(emojiAtLimit).ok).toBe(true);
  });

  it("rejects NUL, which Postgres can't store in text", () => {
    expect(validateMessageBody("a\u0000b").ok).toBe(false);
  });

  it("allows tabs", () => {
    expect(valueOf(validateMessageBody("a\tb"))).toBe("a\tb");
  });
});
