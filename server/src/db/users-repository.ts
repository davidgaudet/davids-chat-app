import type { User } from "@chat/shared";
import type { Database } from "./database.ts";

/**
 * Data access for users. Takes names that are already validated and
 * normalised; deciding what a valid name is belongs to the service layer.
 */
export interface UsersRepository {
  /**
   * Returns the user with this name key, creating one (with `name` as the
   * display name) if none exists yet. `created` says which happened.
   */
  findOrCreate(name: string, nameKey: string): Promise<{ user: User; created: boolean }>;
  /** The user with this id, or null if there is none. */
  findById(id: number): Promise<User | null>;
  /** Every user who has ever joined, ordered by name. */
  listAll(): Promise<User[]>;
}

type UserRow = { id: number; name: string; created_at: Date };

function toUser(row: UserRow): User {
  return { id: row.id, name: row.name, createdAt: row.created_at.toISOString() };
}

export function createUsersRepository(db: Database): UsersRepository {
  return {
    async findOrCreate(name, nameKey) {
      // Two statements on purpose, for two people joining with the same name
      // at the same moment. The UNIQUE constraint on name_key lets exactly one
      // INSERT through; the other inserts nothing. The second statement, the
      // SELECT, then sees the winner's row, because under Postgres's default
      // isolation (READ COMMITTED) each statement sees everything committed
      // before it started.
      //
      // A one-statement version (a CTE combining the INSERT with a SELECT)
      // would be wrong in that race: the whole statement reads from a single
      // snapshot taken before the other insert committed, so it can return no
      // row at all.
      const inserted = await db.query<UserRow>(
        `INSERT INTO users (name, name_key) VALUES ($1, $2)
         ON CONFLICT (name_key) DO NOTHING
         RETURNING id, name, created_at`,
        [name, nameKey],
      );
      if (inserted[0]) return { user: toUser(inserted[0]), created: true };

      const existing = await db.query<UserRow>(
        `SELECT id, name, created_at FROM users WHERE name_key = $1`,
        [nameKey],
      );
      // Users are never deleted, so a conflict guarantees the row exists.
      if (!existing[0]) throw new Error(`No user found for name key "${nameKey}"`);
      return { user: toUser(existing[0]), created: false };
    },

    async findById(id) {
      const rows = await db.query<UserRow>(
        `SELECT id, name, created_at FROM users WHERE id = $1`,
        [id],
      );
      return rows[0] ? toUser(rows[0]) : null;
    },

    async listAll() {
      const rows = await db.query<UserRow>(
        `SELECT id, name, created_at FROM users ORDER BY name_key`,
      );
      return rows.map(toUser);
    },
  };
}
