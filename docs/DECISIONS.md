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

## 011: The real-time layer

2026-12-15

**Actions over HTTP, live updates over a WebSocket.** Join, post and read
history are ordinary HTTP requests, with status codes and JSON errors. The
WebSocket only pushes events from the server: `presence.snapshot`,
`presence.changed`, `user.created` and `message.created`. Slack and Discord
split it the same way. Request/response needs no hand-made matching of replies
to requests, messages can be sent while the socket reconnects, and every
action is easy to test with `fetch`. The cost is two channels, so the client
has to merge what it gets from each (below).

**How a message fans out.** `POST /api/messages` reaches the service, which
validates and stores the message, then publishes `message.created` on the
`EventBus`. Each server instance's gateway is subscribed. It serialises the
event once and writes it to every socket in its registry, including the
sender's, and including watch-only sockets such as the lobby before joining.
The service never knows who is connected.

**Presence is counted, not stored.**
- `Presence` maps each user to their open connection ids. A user is online
  while they have at least one.
- **Scenario 1 (two tabs, close one):** the user stays online.
- **Scenario 2 (refresh):** when the last connection closes, "offline" waits
  for a grace period (5 s). A reconnect inside it cancels the announcement, so
  a refresh doesn't flicker the user offline.
- **Scenario 3 (closed lid, lost network):** the gateway pings every socket
  every 15 s and terminates any that didn't answer the previous ping. That
  produces a normal close, and so the normal offline path.
- Only transitions are published: first connection, and end of the grace
  period.

**Identity on the socket.** A socket opened with `?userId=` counts that user
as online. Without it, the socket only watches, which is what the lobby does.
The gateway checks the user exists, and closes with 4404 if not (for example
after a database reset) or 4400 if the id is malformed, so the client can
send the user back to the lobby. There's no authentication by design, so
anyone could claim any user id. With authentication, identity would come from
a session instead.

**No gaps between a snapshot and live events.** A socket is added to the
registry before anything is awaited, so it receives every event from the
moment it connects. The presence snapshot follows. Clients will apply data
idempotently: users and messages merged by id, presence taken from the
snapshot and then patched by changes. So the client can open the socket first,
fetch over HTTP second, and miss nothing.

**Guards.**
- Clients never send anything over the socket, so incoming frames are capped
  at 1 KB and ignored.
- A socket with more than 1 MB of unsent data is cut off instead of
  buffering forever. It reconnects and catches up.
- Ids from outside are range-checked against Postgres's INTEGER range
  (`ids.ts`), so a huge number gets a 400 rather than an "out of range" 500.

**Composition root.** `server.ts` is the only place that builds the layers and
wires them together. Everything else receives its dependencies, which is what
lets the tests run the real server on in-memory Postgres with millisecond
timings.

**Known limitations.**
- **The event bus and presence are in-memory, so correct for one server
  process only.** On Vercel, a POST and a socket can land on different
  instances. The event would then never reach that socket, and each instance
  would see only its own connections. The Redis versions of `EventBus` and
  `Presence` are the next server-side milestone.
- **Vercel closes WebSockets at the function time limit (300 s on Hobby).**
  The client must reconnect and catch up (milestone 5). The grace period hides
  the reconnect from everyone else.
- **No rate limiting.** One client could flood the room.

**Production check (after milestone 4).** At https://davids-chat.vercel.app,
three runs of an end-to-end script (two users join and connect, one posts)
delivered the message to both users and to a watch-only socket every time.
35 seconds later, everyone showed offline again. At this low traffic Vercel
probably ran a single instance, so the in-memory limitation didn't show.

## 012: The client

2026-12-15

**Layers.** The same split as the server:
- `api.ts` is the only code that makes HTTP calls. Every failure becomes an
  `ApiError` with a message a user can read.
- `hooks/use-chat-socket.ts` is the only code that touches the WebSocket.
- `hooks/use-chat.ts` is the client's application logic: it owns the state,
  syncs after every connect, and exposes `join`, `leave`, `send` and
  `loadOlder`.
- `components/` are presentational: props in, callbacks out, no network.
  `UserList` (with `PresenceDot`) is used by both the lobby and the room.
- `JoinForm` and `Composer` call the shared validation functions, the same
  rules the server enforces.

**State merges; it never appends.** `state/chat-state.ts` is a pure reducer.
Users and messages are merged by id, and messages are kept sorted by id. The
same data can arrive from an HTTP response and the socket, in either order:
- the sender gets their message from the POST response *and* the socket;
- catching up can overlap live events.

The result is identical either way, which unit tests confirm. That makes the
sync rule safe. **On every (re)connect, the socket is open first, then users
and history are fetched over HTTP**, so no event can fall between the two.
The presence snapshot is the exception: it *replaces* the online set, which is
how a reconnect after a server restart clears stale "online" users.

**Reconnecting (scenario 7, and Vercel's connection time limit).**
- Exponential backoff, from 0.5 s doubling to a 15 s ceiling, with random
  jitter, so clients don't all reconnect in the same instant after a restart.
- The browser's `online` event triggers an immediate retry.
- After reconnecting, the client fetches `?after=<last id>` page by page. If
  it fell more than 1,000 messages behind, it jumps to the latest page instead.
- The "Connection lost" banner appears only if reconnecting takes more than
  2 s, so Vercel's routine reconnects don't flash it.
- Sending still works while the socket is down, because it's HTTP.
- A failed send keeps the draft.

**Identity in `localStorage` (scenarios 1 and 2).** It survives refreshes,
and every tab shares it, so a second tab opens already signed in. The `storage`
event keeps tabs in step: leaving in one tab leaves in all. One identity per
browser is a deliberate choice; two people on one browser profile isn't a use
case here.

**When the server no longer knows the user** (socket closed with 4404, or a
POST returns 404, e.g. after a database reset), the client resets all its
state and returns to the lobby with a notice. The browser test caught the
first version of this keeping the old database's users and messages: merging
assumes the server never deletes anything, and a reset breaks that
assumption.

**History (scenario 8).** The room opens with the latest 50 messages, and
"Load older" fetches the page before. Scrolling follows new messages only if
you were already at the bottom, or sent the message yourself. Loading older
messages keeps your place.

**Long messages (scenario 6).** `white-space: pre-wrap` keeps line breaks.
`overflow-wrap: anywhere` wraps even a 2,000-character string with no
spaces. React escapes all text, so messages can't inject HTML.

**Verified in a real browser.** Playwright scripts drove Chrome with two users
in separate browser contexts and checked 30 behaviours, covering:
- live fan-out, multi-line messages, and no duplicate of your own message;
- the empty/overlong composer rules;
- scenarios 1, 2 and 7: a second tab, refresh with no offline flicker, and a
  server SIGKILL then restart, with the banner, a kept draft and catch-up on a
  message posted while disconnected;
- scenario 8 (paging to the first message) and the database-reset path.

The scripts are kept outside the repo for now.

**Known limitations.**
- **A browser can't see WebSocket pings, so the client can't detect a
  silently dead connection.** It relies on the operating system reporting the
  drop, or on the `online` event. The fix is an app-level heartbeat message
  from the server, with the client reconnecting if one doesn't arrive in time.
- **While disconnected, presence shows the last known state.** The banner
  explains it.
- **Paging back keeps every loaded message in the page.** Thousands would want
  list virtualisation.

**Follow-up: EPIPE errors from Vite's proxy in development.** The author saw
`[vite] ws proxy error: write EPIPE` pairs in the terminal on page load.
- **Cause.** React's StrictMode, in development only, mounts every component
  twice (mount, unmount, mount). The socket hook opened a WebSocket on the
  first mount and closed it on the throwaway unmount while the handshake was
  still going through Vite's proxy. The proxy then wrote the server's reply
  into a closed socket.
- **Measured.** Over 10 fresh page loads: 30 WebSockets (Vite's own hot-reload
  socket plus two of ours per load) and 18 EPIPE lines.
- **Fix.** Open the socket on the next tick (`setTimeout(connect, 0)`).
  StrictMode's simulated unmount runs synchronously and cancels the timer
  before any socket exists.
- **After.** 20 WebSockets (one of ours per load), 0 EPIPE lines, and both
  browser suites still pass. Production behaviour is unchanged apart from a
  delay of a few milliseconds.

## 013: Redis for event fan-out and presence across instances

2026-12-15

**Why.** Before this, fan-out and presence lived in one process's memory. On
Vercel, each WebSocket stays on the instance that accepted it, while HTTP
requests can land on any instance. Vercel starts instances for traffic, cold
starts, failover and every deploy. With two instances:
- A message POSTed to B never reached sockets on A. It was saved, but not
  delivered live.
- A snapshot from B showed people connected to A as offline.
- A user with a tab on each instance was announced offline when one closed.

`multi-instance.test.ts` reproduces this with two real servers, each with its
own in-memory state. It passed in production only because low traffic kept
everything on one warm instance.

**Provisioning.**
- The Upstash free plan allows one database, and the account already had one,
  used by the earlier template project. The author chose to share it.
- Every key and the channel are prefixed `davids-chat:`. The template uses
  `chat:*`.
- `REDIS_URL` set (on Vercel) means Redis; unset (local development, tests)
  means in-memory, which is correct for one process.
- `REDIS_URL` is also set for Vercel's "development" environment, but the
  local server never loads env files, so local development stays in-memory.

**The design.**
- **Interchangeable backends.** `realtime/backend.ts` returns an `EventBus` and
  a `Presence`, either in-memory or Redis. Nothing else changed: the gateway,
  service and HTTP layer can't tell which one they have.
- **The event bus is Redis publish/subscribe.** Every instance subscribes to
  one channel. Publishing goes through Redis even for the instance's own
  sockets, so there's a single path and the same order everywhere. It needs
  two connections, because a connection in subscribe mode can't run other
  commands.
- **Presence is a sorted set** of every open connection on any instance
  (`userId:connectionId`, scored by expiry time), plus a set of users
  announced online.
  - Instances renew their own entries every 30 s; an entry expires after 90 s
    without renewal. So a crashed instance's users go offline on their own.
    That's still "derived from who is connected", not a stored `is_online`
    flag: every entry dies unless a live connection keeps renewing it.
  - Two small Lua scripts run atomically in Redis:
    - *connect*: add the connection, then mark the user online if needed.
    - *sweep*: drop expired connections, then mark offline anyone left with
      none.
  - Each online and offline change is announced exactly once, whichever
    instance gets there first, with no check-then-act race.
- **Grace period across instances.** A closing connection isn't deleted; its
  expiry becomes "now + 5 s", followed by a sweep. A refresh that reconnects
  to a *different* instance within 5 s keeps the user online.
- **Snapshots sweep first,** so they never include expired connections, even
  if nobody was online to notice a crash.
- **Shutdown releases connections.** On shutdown (SIGTERM), an instance gives
  all its connections the grace expiry in one command, then ignores the
  sockets' late close events. Clients that reconnect elsewhere within 5 s
  never show as offline.
- **Publishing doesn't block requests.** The message is already in Postgres,
  so a slow or reconnecting Redis mustn't delay or fail `POST /api/messages`.
  Clients catch up on anything they missed.
- **No ghost connections.** A socket's close waits for its presence "connect"
  to finish, because with Redis "connect" is asynchronous. A close that
  overtook it would leave a connection behind.

**Command budget (Upstash free plan: 500K a month).** An instance with
sockets sends about 7 commands a minute: one renewal per 30 s, and one sweep
per 60 s, which Upstash bills as about 5. That's roughly 10K a day, so even a
tab left open around the clock fits within the free quota. Each new socket
adds about 8 more (connect and snapshot), and each message 1 (PUBLISH).
Detecting dead *clients* stays in-process (WebSocket pings, no Redis).

**Tests.**
- The gateway scenario suite runs twice, once per backend. It checks fan-out,
  snapshots, two tabs (scenario 1), refresh (2) and dead connections (3).
- `multi-instance.test.ts` runs two real servers:
  - each with separate in-memory state: shows the bug;
  - sharing one in-memory backend: the concept, needing no Redis;
  - with real Redis: fan-out and presence across instances, scenario 1 with a
    device on each instance, a refresh that lands on the other instance, and
    an instance cut off from Redis (a crash or partition) whose users expire
    and are announced offline.
- The Redis tests start a throwaway `redis-server` on a free port, and skip
  themselves if Redis isn't installed, so `pnpm test` still needs no setup.
- Both browser suites (30 checks) also pass with the app running on Redis.

**Bugs the tests caught.**
- The periodic sweep only ran on instances with signed-in connections. An
  instance serving only lobby viewers would never notice a crashed instance's
  users. It now always sweeps; idle instances are frozen by Vercel anyway.
- During shutdown, sockets closing late tried to use already-closed Redis
  connections. Presence now releases everything up front and ignores late
  calls.

**Known limitations.**
- **Pub/sub doesn't replay missed events.** If an instance's subscription
  drops briefly, its sockets miss what was published meanwhile, and only see
  it at their next reconnect and catch-up. Redis Streams, with a cursor per
  instance, could replay instead, at the cost of more moving parts. Another
  fix: after re-subscribing, the gateway tells its clients to catch up.
- **A crashed instance's users take up to about 2.5 minutes** (90 s expiry
  plus the sweep interval) to show offline. A clean shutdown or a disconnect
  takes 5 s.
- **Each sweep reads every open connection.** That's fine into the thousands.
  Beyond that, per-user keys or keyspace notifications would scale better.
- **Expiry uses each instance's clock.** Vercel's clocks are synchronised;
  Redis's own `TIME` would remove even that dependency.
