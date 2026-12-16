import type { User } from "@chat/shared";
import { sortUsersForDisplay } from "../state/chat-state.ts";
import { PresenceDot } from "./PresenceDot.tsx";

type UserListProps = {
  users: User[];
  /** False while the list is still loading. */
  loaded: boolean;
  onlineUserIds: ReadonlySet<number>;
  /** Marks this user as "you". */
  currentUserId?: number;
};

/** Everyone who has ever joined, online first. Used in both the lobby and the chat room. */
export function UserList({ users, loaded, onlineUserIds, currentUserId }: UserListProps) {
  const onlineCount = users.filter((user) => onlineUserIds.has(user.id)).length;

  return (
    <section className="user-list" aria-label="People">
      <h2>
        People <span className="muted">· {onlineCount} online</span>
      </h2>
      {users.length === 0 ? (
        <p className="muted">{loaded ? "Nobody has joined yet." : "Loading…"}</p>
      ) : (
        <ul>
          {sortUsersForDisplay(users, onlineUserIds).map((user) => (
            <li key={user.id}>
              <PresenceDot online={onlineUserIds.has(user.id)} />
              <span className="user-name">{user.name}</span>
              {user.id === currentUserId && <span className="muted"> (you)</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
