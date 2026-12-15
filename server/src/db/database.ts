import { mkdir } from "node:fs/promises";
import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { migrate } from "./schema.ts";

/**
 * The one thing the repositories need from a database: run a parameterised SQL
 * statement and get the rows back. Two implementations sit behind it:
 *
 * - "postgres": a real Postgres server over the network (Neon, when hosted on
 *   Vercel), through a `pg` connection pool.
 * - "pglite": PGlite, which is Postgres compiled to WebAssembly and running
 *   inside this process. Used for local development and tests, so they need
 *   no database server.
 *
 * Both are real Postgres, so the repositories' SQL is identical for each.
 */
export interface Database {
  query<Row>(sql: string, params?: unknown[]): Promise<Row[]>;
  close(): Promise<void>;
}

/**
 * True if `error` is Postgres's "foreign key violation" (SQLSTATE 23503).
 * Both `pg` and PGlite expose the SQLSTATE as `error.code`.
 */
export function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23503";
}

export type DatabaseOptions =
  | { kind: "postgres"; url: string }
  /** `dataDir` is a folder path, or "memory://" for a throwaway in-memory database. */
  | { kind: "pglite"; dataDir: string };

/**
 * Opens a database and brings its schema up to date.
 *
 * Returns immediately: connecting and migrating happen on the first query, and
 * every query waits for them. That keeps server start-up synchronous, which
 * the Vercel entry point needs, because it exports the server object directly.
 * If connecting or migrating fails, the next query tries again rather than
 * failing forever.
 */
export function openDatabase(options: DatabaseOptions): Database {
  let ready: Promise<Database> | undefined;

  function whenReady(): Promise<Database> {
    ready ??= connect(options)
      .then(async (db) => {
        await migrate(db);
        return db;
      })
      .catch((error: unknown) => {
        ready = undefined; // let the next query retry
        throw error;
      });
    return ready;
  }

  return {
    async query<Row>(sql: string, params?: unknown[]) {
      return (await whenReady()).query<Row>(sql, params);
    },
    async close() {
      if (ready) await (await ready).close();
    },
  };
}

async function connect(options: DatabaseOptions): Promise<Database> {
  return options.kind === "postgres"
    ? connectPostgres(options.url)
    : connectPglite(options.dataDir);
}

function connectPostgres(url: string): Database {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  // On Vercel, close idle connections before an instance is suspended, so
  // they don't leak. Does nothing when running anywhere else.
  attachDatabasePool(pool);
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      const result = await pool.query(sql, params);
      return result.rows as Row[];
    },
    close: () => pool.end(),
  };
}

async function connectPglite(dataDir: string): Promise<Database> {
  // Imported only when needed, so the hosted server never loads PGlite's
  // WebAssembly.
  const { PGlite } = await import("@electric-sql/pglite");
  // PGlite creates only the last folder in the path; on a fresh checkout the
  // parent (server/data/) doesn't exist yet.
  if (!dataDir.startsWith("memory://")) await mkdir(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir);
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      const result = await db.query<Row>(sql, params);
      return result.rows;
    },
    close: () => db.close(),
  };
}
