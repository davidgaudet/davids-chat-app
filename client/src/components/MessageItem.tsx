import type { ChatMessage } from "@chat/shared";
import { formatFullTime, formatMessageTime } from "../format.ts";

/** One message: author, time, and the text exactly as sent (line breaks kept; React escapes HTML). */
export function MessageItem({ message, isOwn }: { message: ChatMessage; isOwn: boolean }) {
  return (
    <li className={`message ${isOwn ? "own" : ""}`}>
      <div className="message-meta">
        <span className="message-author">{message.authorName}</span>
        <time dateTime={message.createdAt} title={formatFullTime(message.createdAt)} className="muted">
          {formatMessageTime(message.createdAt)}
        </time>
      </div>
      <p className="message-body">{message.body}</p>
    </li>
  );
}
