import type { Database } from "./database.ts";

/**
 * The schema, applied whenever a database is opened. Every statement is
 * idempotent (`IF NOT EXISTS`), so re-running it on an existing database
 * changes nothing. A bigger app would use versioned migrations run once per
 * deploy instead (see docs/DECISIONS.md).
 *
 * Notes on the design:
 * - Ids are INTEGER, not BIGINT: the `pg` driver returns BIGINT as a string
 *   while PGlite returns a number, and INTEGER's 2 billion rows is plenty here.
 * - `users.name_key` is the identity: the name normalised so that "dj", "DJ"
 *   and " DJ " are one user. Its UNIQUE constraint is also what makes two
 *   simultaneous joins with the same name end up as a single user.
 * - There is no "is_online" column. Online status is derived from live
 *   connections and never stored.
 * - Messages are read newest-first by id (paging back through history), which
 *   the primary key index already serves, so no extra index is needed.
 */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
     id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     name       TEXT        NOT NULL CHECK (name <> ''),
     name_key   TEXT        NOT NULL UNIQUE CHECK (name_key <> ''),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS messages (
     id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     user_id    INTEGER     NOT NULL REFERENCES users (id),
     body       TEXT        NOT NULL CHECK (body <> ''),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

export async function migrate(db: Database): Promise<void> {
  for (const statement of STATEMENTS) {
    await db.query(statement);
  }
}
