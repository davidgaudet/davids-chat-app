import { useState, type FormEvent } from "react";
import { normalizeName, type User } from "@chat/shared";

type JoinFormProps = {
  users: User[];
  onJoin(name: string): Promise<void>;
};

/**
 * Name-only join. Uses the same name rules as the server (from @chat/shared)
 * to say up front whether this creates a new user or rejoins an existing one.
 */
export function JoinForm({ users, onJoin }: JoinFormProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const normalized = normalizeName(name);
  const existingUser = normalized.ok
    ? users.find((user) => {
        const key = normalizeName(user.name);
        return key.ok && key.value.nameKey === normalized.value.nameKey;
      })
    : undefined;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!normalized.ok) {
      setError(normalized.error);
      return;
    }
    setJoining(true);
    setError(null);
    try {
      await onJoin(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't join. Please try again.");
      setJoining(false);
    }
  }

  return (
    <form className="join-form" onSubmit={handleSubmit} noValidate>
      <label htmlFor="join-name">Your name</label>
      <div className="row">
        <input
          id="join-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="nickname"
          autoFocus
          disabled={joining}
          aria-describedby="join-hint"
        />
        <button type="submit" disabled={joining || name.trim() === ""}>
          {joining ? "Joining…" : "Join"}
        </button>
      </div>
      <p id="join-hint" className={error ? "error" : "muted"} role={error ? "alert" : undefined}>
        {error ??
          (existingUser
            ? `You'll rejoin as ${existingUser.name}.`
            : "No password needed. A new name creates a user; an existing name rejoins as them.")}
      </p>
    </form>
  );
}
