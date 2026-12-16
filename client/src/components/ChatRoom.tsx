import type { User } from "@chat/shared";
import type { ChatState } from "../state/chat-state.ts";
import type { Identity } from "../state/identity.ts";
import { Composer } from "./Composer.tsx";
import { MessageList } from "./MessageList.tsx";
import { UserList } from "./UserList.tsx";

type ChatRoomProps = {
  identity: Identity;
  users: User[];
  state: ChatState;
  onSend(body: string): Promise<void>;
  onLoadOlder(): Promise<void>;
  onRetryHistory(): void;
  onLeave(): void;
};

/** The single shared room: history and composer, with everyone's status alongside. */
export function ChatRoom({
  identity,
  users,
  state,
  onSend,
  onLoadOlder,
  onRetryHistory,
  onLeave,
}: ChatRoomProps) {
  return (
    <div className="room">
      <header className="room-header">
        <h1>Chat</h1>
        <span className="muted">
          Signed in as <strong>{identity.name}</strong>
        </span>
        <button type="button" className="link" onClick={onLeave}>
          Leave
        </button>
      </header>
      <main className="room-main">
        <MessageList
          messages={state.messages}
          currentUserId={identity.userId}
          historyStatus={state.historyStatus}
          hasOlderMessages={state.hasOlderMessages}
          onLoadOlder={onLoadOlder}
          onRetry={onRetryHistory}
        />
        <Composer onSend={onSend} />
      </main>
      <aside className="room-sidebar">
        <UserList
          users={users}
          loaded={state.usersLoaded}
          onlineUserIds={state.onlineUserIds}
          currentUserId={identity.userId}
        />
      </aside>
    </div>
  );
}
