# Decision log

Short records of the calls made while building this app, oldest first. Each
says what was decided, why, and what it costs.

## 001: Start from scratch instead of the Vercel WebSocket chat template

2026-12-15

Vercel's [real-time chat template](https://vercel.com/kb/guide/real-time-chat-websockets)
does live messaging well, but it misses much of this spec:

- Identity is a random ID per browser tab. There is no "rejoin as an existing
  user by name", and no handling of names that differ only by case or spacing.
- There is no user table, so it can't list everyone who has ever joined or show
  who is offline.
- History is a Redis stream capped at 200 entries, and only 50 are shown on
  join.
- Running it locally needs a Vercel account (`vercel dev`) and a Redis
  database. That breaks the spec's "assume a clean machine" setup.

Ideas kept from it: counting presence per user across several connections,
reconnecting with backoff, and fanning messages out across server instances
through Redis.

## 002: Node, `ws` and React with Vite, all in TypeScript

2026-12-15

- One language for the client, the server and the protocol types they share.
- The `ws` library directly, rather than Socket.IO. The connection registry,
  the broadcast loop and the heartbeat are our own code, and those are the
  parts the exercise wants to see. The cost is writing reconnect and heartbeat
  logic ourselves.
- Express for the few HTTP routes, because it is small and widely known.

## 003: SQLite through libSQL, with Turso when hosted

2026-12-15. **Superseded by 006.**

- A relational database fits the data: users, and messages that reference
  them. The spec also suggests one.
- Locally it is a plain SQLite file, so there is nothing to install: no
  database server and no Docker. A reviewer runs `pnpm install && pnpm dev`.
- Vercel has no persistent disk. The hosted app points the same libSQL client
  at Turso, a hosted SQLite service, so the driver and the SQL stay the same;
  only environment variables change.

## 004: Host on Vercel, so assume several server instances

2026-12-15

The author wants the app hosted so interviewers can try it. On Vercel,
WebSockets run on Vercel Functions, which shapes the design:

- Each connection is pinned to one instance. Instances come and go, and a
  reconnect may land on a different one. So one process's memory can't be the
  source of truth for fan-out or presence.
- Both sit behind small interfaces. In-memory versions serve local development
  and tests; Redis (Upstash) versions serve the hosted app.
- Vercel closes connections when the function reaches its time limit, 300
  seconds on the Hobby plan. So clients must reconnect and catch up on missed
  messages. The same code covers spec scenario 7, a server restart.

## 005: A pnpm workspace with a `shared` package

2026-12-15

- Limits and protocol types are defined once and imported by both sides, so
  the client and the server can't drift apart.
- `shared` exports TypeScript source, which `tsx` and Vite compile. Revisit
  this if the Vercel build needs compiled JavaScript.
- Relative imports use `.ts` extensions, and `erasableSyntaxOnly` is on. The
  code is then something Node 24 can run directly, with no bundler-specific
  import resolution.

## 006: Postgres, with PGlite locally and Neon when hosted

2026-12-15. Replaces 003.

- The author has used Neon Postgres before. The spec says to pick familiar
  tools, and the author has to defend the choice in the interview.
- Postgres is also the more conventional answer to "what changes at scale?".
- The catch with Postgres is local setup: a reviewer would need a database
  server or a Neon account. [PGlite](https://pglite.dev) removes that. It is
  real Postgres compiled to WebAssembly, installed as an npm package, and it
  runs inside the Node process. Local data lives in a folder.
- The hosted app uses Neon. Both are real Postgres, so the SQL is identical.
  Only the small connection module differs: two versions behind one
  `query(sql, params)` function.
- The cost is two database clients instead of one, and PGlite is a few MB of
  WebAssembly.

## 007: Deploy with Vercel Services; ship the server as one bundled file

2026-12-15. **Superseded by 008** after the test deploy.

- Vercel Services (in beta) deploys the Vite site and the Express server as one
  project. Requests to `/api/*`, including the WebSocket at `/api/ws`, go to
  the server. Everything else goes to the site.
- Vercel's docs don't say whether its build handles relative imports ending in
  `.ts`, or a workspace package that exports TypeScript source. They also say
  Vercel does no bundling for Express.
- So the server's build step uses esbuild to bundle the server, `shared` and
  all dependencies into one plain JavaScript file, `server/dist/vercel.mjs`,
  and Vercel deploys that file. Local development still runs the TypeScript
  directly with `tsx`.
- The server has two entry files. `src/index.ts` starts listening for local
  development. `src/vercel.ts` exports the server for Vercel to run.

## 008: Let Vercel compile the server; drop the custom bundle

2026-12-15. Replaces 007.

- **The first deploy failed** with `ENTRYPOINT_NOT_FOUND`. Vercel checks that
  a service's `entrypoint` file exists when it reads `vercel.json`, before any
  build runs. `dist/vercel.mjs` only exists after the build, so a build output
  can't be the entry file.
- **Reproduced locally.** I copied the committed files into a scratch folder,
  which matches Vercel's clean checkout, and ran `vercel build`. That showed
  how Vercel builds an Express service. Its backend builder compiles the entry
  file with the Rolldown bundler. It rewrites relative `.ts` imports to `.mjs`.
  It compiles the TypeScript source of the `@chat/shared` workspace package.
  It copies npm packages in as they are.
- **Ran the result.** Running the function Vercel built gave working HTTP and
  WebSocket responses.
- **So the entry is now the source file `server/src/vercel.ts`, and the esbuild
  step is gone.** That is less code to maintain and explain, and it was only
  guarding against the unknowns Vercel turned out to handle.
- **Live check** at https://davids-chat.vercel.app: the page, `/api/health` and
  a WebSocket round trip through the `/api/*` rewrite all work. The WebSocket
  connects in about 320 ms.
- **Also learned:**
  - Vercel's backend builder runs the service's `build` script automatically,
    if it has one.
  - The project's framework preset doesn't matter: `services` in `vercel.json`
    takes priority.

## 009: The data layer

2026-12-15

**Provisioning.** Neon was added through the Vercel Marketplace (`vercel
install neon`), in `iad1`, the same region as the Vercel functions. It sets
`DATABASE_URL`, which points at Neon's connection pooler, on every
environment. Local development and tests never use it: with `DATABASE_URL`
unset, the server uses PGlite.

**Driver.** `pg` with a connection pool, plus `attachDatabasePool` from
`@vercel/functions`, which is Vercel's recommended setup for long-lived
functions. Neon's HTTP driver was the alternative, but `pg` has the same
`query(sql, params)` shape as PGlite, so each version of the connection module
is about ten lines.

**Lazy connection.** `openDatabase()` returns at once. The first query waits
for the connection and the schema. The Vercel entry exports the server object
directly, so start-up can't await anything. A failed start-up is retried on the
next query instead of failing the instance forever.

**Schema.**
- `users(id, name, name_key UNIQUE, created_at)` and
  `messages(id, user_id, body, created_at)`.
- Ids are `INTEGER`, because `pg` returns `BIGINT` as a string but PGlite
  returns a number.
- `name_key` is the identity, so "dj", "DJ" and " DJ " are one user.
- The display name is whatever the user typed first.
- Never deleting rows means no deletion edge cases.
- Online status is not stored anywhere.

**Joining with a name at the same moment (scenario 4).** Joining is an `INSERT
... ON CONFLICT DO NOTHING`, then a separate `SELECT`. The UNIQUE constraint
picks one winner. The separate SELECT sees the winner's committed row. A single
statement combining the two (a CTE) would read from one snapshot taken before
the winner committed, so in that exact race it could return no row.

**100,000 messages (scenario 8).** History is paged by id ("the 50 before id
X"), which walks the primary key index backwards. A test with 100,000 rows
checks the query plan to prove it. OFFSET paging would slow down page after
page.

**Known limitations.**
- **Schema set-up runs on every start, not as versioned migrations.** It is
  idempotent, but two instances starting at the same moment against an *empty*
  database could race on `CREATE TABLE`. That only matters on a very first
  deploy. A real app would run versioned migrations, such as
  `node-pg-migrate`, once per deploy.
- **Preview and production deployments share one database.** Neon can give
  each preview its own database branch; not worth setting up here.
- **Catching up by "messages after id X" assumes ids become visible in
  order.** Two inserts in flight together can commit out of order, so a client
  could see id 6 before id 5 exists and then skip 5. The window is
  milliseconds. The fix is to catch up by a time window with overlap, or to
  assign ids from a single writer.

## 010: The service layer and input rules

2026-12-15

**Where the rules live.** Name and message rules are pure functions in
`shared/src/validation.ts`. The server applies them as the authority, and the
client will apply the same functions for early feedback, so the two can't
disagree. They return `{ ok, value | error }` instead of throwing, because
invalid input is an expected outcome. The service turns a failure into a
`ValidationError`, which the transport layer maps to a 400 response.

**Names (scenario 5).**
- Whitespace is trimmed, and inner runs collapse to one space.
- Case is kept for display, but the identity key is lowercased.
- The key is also NFKC-normalised, so full-width "ＤＪ" matches "DJ".
- Empty, invisible-only (such as zero-width spaces), over-32-character and
  control-character names are rejected.
- **Not handled:** lookalikes from different scripts, such as Cyrillic "а" and
  Latin "a", are still different users. So are some edge cases of full Unicode
  case folding. Fixing them means a "confusables" mapping, which is overkill
  without authentication anyway.

**Messages (scenario 6).**
- Line endings are normalised, the message is trimmed, and inner line breaks
  are kept.
- Empty, whitespace-only and invisible-only messages are rejected.
- Messages over 2,000 characters are **rejected, not truncated**, so nobody's
  message is silently cut.
- Control characters other than tab and newline are rejected. A probe showed
  Postgres refuses NUL in text, so without this rule such a message would have
  become a 500 error.
- Lengths count Unicode code points, so an emoji counts as one character, not
  two.

**Unknown users.** Posting as a user id that doesn't exist fails the
`messages.user_id` foreign key. The repository turns Postgres error 23503 into
a `NotFoundError` (a 404). The constraint is the check, so there's no extra
lookup before every insert.

**History requests.** Pages default to 50 messages. Asking for more than 100
gets 100, rather than an error. Invalid limits or cursors, or both `before` and
`after` at once, are a `ValidationError`.

**Tests.** The service tests run the real service and repositories against
in-memory PGlite, not mocks. They cover scenarios 4, 5 and 6 from start to
finish, below the transport layer.
