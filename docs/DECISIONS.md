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
- **Also learned:**
  - Vercel's backend builder runs the service's `build` script automatically,
    if it has one.
  - The project's framework preset doesn't matter: `services` in `vercel.json`
    takes priority.
