import { useMemo } from "react";
import { ChatRoom } from "./components/ChatRoom.tsx";
import { ConnectionBanner } from "./components/ConnectionBanner.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { useChat } from "./hooks/use-chat.ts";

/** Picks the screen: the lobby until this browser has joined, then the chat room. */
export function App() {
  const chat = useChat();
  const users = useMemo(() => Object.values(chat.state.usersById), [chat.state.usersById]);

  return (
    <>
      <ConnectionBanner status={chat.state.connection} />
      {chat.identity ? (
        <ChatRoom
          identity={chat.identity}
          users={users}
          state={chat.state}
          onSend={chat.send}
          onLoadOlder={chat.loadOlder}
          onRetryHistory={chat.retryHistory}
          onLeave={chat.leave}
        />
      ) : (
        <Lobby
          users={users}
          usersLoaded={chat.state.usersLoaded}
          onlineUserIds={chat.state.onlineUserIds}
          notice={chat.notice}
          onJoin={chat.join}
        />
      )}
    </>
  );
}
