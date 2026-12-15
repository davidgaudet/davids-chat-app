import { useState, type FormEvent, type KeyboardEvent } from "react";
import { characterCount, LIMITS, validateMessageBody } from "@chat/shared";

/**
 * The message box. Applies the server's own message rules (from @chat/shared)
 * as you type, so an empty or overlong message never gets sent (scenario 6).
 * The server still checks everything.
 *
 * Enter sends; Shift+Enter adds a line break. If sending fails, the draft
 * stays so nothing is lost.
 */
export function Composer({ onSend }: { onSend(body: string): Promise<void> }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validation = validateMessageBody(draft);
  const length = characterCount(draft.trim());
  const tooLong = length > LIMITS.messageMaxLength;
  const showCounter = length > LIMITS.messageMaxLength * 0.8;

  async function send() {
    if (!validation.ok || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSend(validation.value);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send. Please try again.");
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <label htmlFor="composer-input" className="visually-hidden">
        Message
      </label>
      <textarea
        id="composer-input"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Write a message… (Enter to send, Shift+Enter for a new line)"
        rows={2}
        aria-invalid={tooLong}
        aria-describedby="composer-status"
      />
      <button type="submit" disabled={!validation.ok || sending}>
        {sending ? "Sending…" : "Send"}
      </button>
      <p id="composer-status" className={error || tooLong ? "error" : "muted"} aria-live="polite">
        {error ?? (tooLong && !validation.ok ? validation.error : "")}
        {showCounter && (
          <span className="counter">
            {" "}
            {length} / {LIMITS.messageMaxLength}
          </span>
        )}
      </p>
    </form>
  );
}
