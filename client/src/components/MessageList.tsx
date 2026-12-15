import { useLayoutEffect, useRef, useState } from "react";
import type { ChatMessage } from "@chat/shared";
import type { HistoryStatus } from "../state/chat-state.ts";
import { MessageItem } from "./MessageItem.tsx";

type MessageListProps = {
  messages: ChatMessage[];
  currentUserId: number;
  historyStatus: HistoryStatus;
  hasOlderMessages: boolean;
  onLoadOlder(): Promise<void>;
  onRetry(): void;
};

/** How close to the bottom (px) still counts as "reading the latest". */
const NEAR_BOTTOM_PX = 80;

/**
 * The scrolling message history.
 *
 * Only a page of history is loaded at first (scenario 8); "Load older" fetches
 * the page before. Scrolling follows new messages only if you were already at
 * the bottom or sent the message yourself, so reading back through history
 * isn't interrupted. Loading older messages keeps your place, rather than
 * jumping.
 */
export function MessageList({
  messages,
  currentUserId,
  historyStatus,
  hasOlderMessages,
  onLoadOlder,
  onRetry,
}: MessageListProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const previousRef = useRef({ firstId: 0, lastId: 0, scrollHeight: 0 });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const firstId = messages[0]?.id ?? 0;
    const last = messages.at(-1);
    const previous = previousRef.current;

    if (previous.firstId && firstId < previous.firstId) {
      // Older messages were added above: keep the same messages in view.
      scroller.scrollTop += scroller.scrollHeight - previous.scrollHeight;
    } else if (last && last.id !== previous.lastId) {
      if (nearBottomRef.current || last.userId === currentUserId) {
        scroller.scrollTop = scroller.scrollHeight;
      }
    }
    previousRef.current = { firstId, lastId: last?.id ?? 0, scrollHeight: scroller.scrollHeight };
  }, [messages, currentUserId]);

  function handleScroll() {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    nearBottomRef.current =
      scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM_PX;
  }

  async function loadOlder() {
    setLoadingOlder(true);
    setOlderError(null);
    try {
      await onLoadOlder();
    } catch (error) {
      setOlderError(error instanceof Error ? error.message : "Couldn't load older messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <div className="message-list" ref={scrollerRef} onScroll={handleScroll}>
      {hasOlderMessages && (
        <div className="load-older">
          <button type="button" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
          {olderError && <p className="error">{olderError}</p>}
        </div>
      )}
      {historyStatus === "loading" && messages.length === 0 && <p className="muted center">Loading messages…</p>}
      {historyStatus === "error" && (
        <p className="error center">
          Couldn't load messages.{" "}
          <button type="button" className="link" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
      {historyStatus === "loaded" && messages.length === 0 && (
        <p className="muted center">No messages yet. Say hello!</p>
      )}
      <ol aria-label="Messages">
        {messages.map((message) => (
          <MessageItem key={message.id} message={message} isOwn={message.userId === currentUserId} />
        ))}
      </ol>
    </div>
  );
}
