import type { User } from "@chat/shared";
import { JoinForm } from "./JoinForm.tsx";
import { UserList } from "./UserList.tsx";

type LobbyProps = {
  users: User[];
  usersLoaded: boolean;
  onlineUserIds: ReadonlySet<number>;
  notice: string | null;
  onJoin(name: string): Promise<void>;
};

/** The first screen: everyone who has ever joined, live, and a form to join. */
export function Lobby({ users, usersLoaded, onlineUserIds, notice, onJoin }: LobbyProps) {
  return (
    <main className="lobby">
      <h1>Chat</h1>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <JoinForm users={users} onJoin={onJoin} />
      <UserList users={users} loaded={usersLoaded} onlineUserIds={onlineUserIds} />
    </main>
  );
}
