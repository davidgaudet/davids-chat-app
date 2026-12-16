# Chat

A small real-time chat app. You join with just a name, see everyone who has
ever joined and who is online right now, and messages and presence update
live for everyone, with no refresh.

**Live demo:** https://davids-chat.vercel.app. 

![The chat room: messages with author and time, and the people list with online status](docs/screenshots/chat-room.png)

**Stack:** TypeScript throughout.
- **Server:** Node, Express, and WebSockets with [`ws`](https://github.com/websockets/ws).
- **Client:** React and Vite.
- **Database:** Postgres, running embedded locally ([PGlite](https://pglite.dev)), and
  [Neon](https://neon.tech) when hosted.
- **Multi-instance state:** Redis ([Upstash](https://upstash.com)) when hosted.

**Further reading:**
- [`docs/DECISIONS.md`](docs/DECISIONS.md) records each decision as it was made, why, and
  what it cost, including the ones I reversed.
- [`CLAUDE.md`](CLAUDE.md) and [`docs/AI_PROMPT_LOG.md`](docs/AI_PROMPT_LOG.md) are the AI
  instruction files ([AI usage](#ai-usage)).

---

## Setup

You need **Node.js 22.12 or later** (24 LTS recommended) and **pnpm**. Nothing
else: no database server, no Docker and no accounts.

```sh
# 1. Install Node.js from https://nodejs.org, then pnpm:
npm install -g pnpm            # or, on Node 22 or 24: corepack enable

# 2. Get the code and install dependencies
git clone <this repo> davids-chat-app
cd davids-chat-app
pnpm install

# 3. Run it
pnpm dev
```

Open **http://localhost:5173**. `pnpm dev` starts two processes:
- the API and WebSocket server on port 3001;
- the Vite dev server on port 5173, which forwards `/api` (including the
  WebSocket) to the API server.

**Data** is stored by PGlite, which is real Postgres compiled to WebAssembly
and runs inside the server process, in `server/data/`. It survives restarts.
Delete that folder to start fresh.

### Tests

```sh
pnpm test        # 98 tests across the shared, server and client packages
pnpm typecheck
```

14 of the server tests exercise the Redis code against a real Redis server.
They start their own throwaway `redis-server` if one is installed (for
example `brew install redis`, or `apt install redis-server`), and **skip
themselves otherwise**, so `pnpm test` needs no setup.

### Configuration (all optional)

The server reads these from the environment. It doesn't load `.env` files.

| Variable | When unset | Purpose |
|---|---|---|
| `PORT` | `3001` | API server port |
| `DATABASE_URL` | PGlite in `server/data/pglite` | Use a real Postgres server instead (Neon in production) |
| `PGLITE_DATA_DIR` | `server/data/pglite` | Where PGlite keeps its files (`memory://` for throwaway) |
| `REDIS_URL` | in-memory | Share events and presence through Redis (needed when running several server instances) |
| `REDIS_KEY_PREFIX` | `davids-chat:` | Namespace for Redis keys and the channel |

For example, run locally the way production does, with Redis:
`REDIS_URL=redis://localhost:6379 pnpm dev`.

### Deployment

Hosting was out of scope for the exercise, but I wanted interviewers to be
able to try the app.
- **Vercel:** it runs as one project with two
  [Vercel Services](https://vercel.com/docs/services): the Vite site and the
  Express server. See [`vercel.json`](vercel.json).
- **Data and real-time state:** Neon (Postgres) and Upstash (Redis) are
  connected through the Vercel Marketplace, which sets `DATABASE_URL` and
  `REDIS_URL`.
- **Deploys:** every push to `master` deploys.
- **Analytics:** [Vercel Web Analytics](https://vercel.com/docs/analytics)
  counts page views on the deployed site. It uses no cookies, and local
  development sends nothing.

---

## Assumptions

The spec leaves some things open on purpose. These are the calls I made.

- **Identity is the name, compared ignoring case and whitespace.**
  - `dj`, `DJ` and `" DJ "` are one user.
  - The **first spelling sticks** as the display name: rejoining as `dj` shows
    `DJ`.
  - Names are 1 to 32 characters. Inner whitespace collapses to one space, and
    Unicode lookalike encodings (full-width `ＤＪ`) match.
- **No authentication means trust.** Anyone can join as any name. The API
  trusts the `userId` the client sends. That's acceptable because the spec
  rules out auth; with auth, identity would come from a session.
- **One identity per browser.** It's kept in `localStorage`, so every tab and
  every refresh stays signed in as the same user. **Leave** signs out of all
  tabs.
- **"Online" means at least one open connection,** with a 5-second grace
  period before announcing "offline", so a refresh doesn't flicker. Visitors
  on the lobby who haven't joined aren't counted as online.
- **"Show all past messages" means all of them are reachable, not all loaded
  at once.** The room opens with the latest 50, and **Load older messages**
  pages back to the very first. Loading 100,000 messages at once wouldn't be
  usable.
- **Messages are plain text,** 1 to 2,000 characters after trimming.
  - Line breaks are kept.
  - Empty, whitespace-only and invisible-only messages are rejected.
  - Overlong messages are **rejected, not truncated**, so nobody's message is
    silently cut.
- **Timestamps are assigned by the server** and shown in the viewer's own time
  zone.
- **The user list isn't paged.** I assumed the number of users stays
  manageable; messages are the part that grows without limit.
- **Nothing is ever deleted** (editing and deleting were out of scope). The
  code relies on that: the client merges data from the server, and never needs
  to remove anything.

---

## Architecture

### Code layout

```
shared/   Used by both sides: limits, wire protocol types, input validation rules
server/
  src/
    db/         Data access: connection (Postgres or PGlite), schema, one repository per table
    services/   Application logic: join, post, list users, read history. No HTTP, sockets or SQL.
    http/       Transport: REST routes, request-shape checks, error → status mapping
    realtime/   Transport: WebSocket gateway, event bus, presence (in-memory or Redis versions)
    server.ts   Composition root: the only place the layers are built and wired together
    index.ts    Local entry (listens on a port); vercel.ts is the Vercel entry
client/
  src/
    api.ts      The only code that calls HTTP
    hooks/      use-chat-socket (the only code touching the WebSocket; reconnects) and use-chat (state + actions)
    state/      A pure reducer holding all UI state; the stored identity
    components/ Presentational components: props in, callbacks out, no network
```

The server has three layers, and each depends only on the one below it:
**transport** (HTTP routes, WebSocket gateway) calls **services**, which call
**repositories**.
- Only repositories contain SQL.
- Only the transport layer knows about HTTP or sockets.
- Dependencies are passed in, never imported, so the tests run the real server
  on a throwaway in-memory database, and can even run two server instances
  side by side.

The client follows the same idea:
- `api.ts` and `use-chat-socket.ts` are the only code that touches the
  network;
- `use-chat.ts` is the client's application logic;
- the components only render. `UserList` and `PresenceDot` are reused by the
  lobby and the room, and `JoinForm` and `Composer` call the same validation
  functions as the server.

### How a message gets from one browser to everyone else

**Actions go over HTTP, and live updates come back over a WebSocket**, the
same split Slack and Discord use. Posting is a normal request, with real
status codes and error messages. It works even while the socket is
reconnecting, and every action is easy to test.

```
Alice ──POST /api/messages──▶ http/api.ts ─▶ ChatService.postMessage
                                               ├─ validate, then INSERT into Postgres
                                               └─ EventBus.publish(message.created)
                                                     │  (Redis pub/sub when hosted)
                                        ┌────────────┴────────────┐
                                  instance A's gateway      instance B's gateway
                                        │                         │
                                 its sockets ──▶ browsers  its sockets ──▶ browsers
```

**The fan-out.**
- Each server instance's gateway keeps the list of sockets connected to *it*,
  and subscribes to the event bus. Every event is serialised once and written
  to each of its sockets, including the sender's and watch-only lobby sockets.
- **On Vercel there can be several instances.** Each WebSocket stays on the
  instance that accepted it, while a POST can land on any instance. So the bus
  is Redis publish/subscribe, which reaches every instance. Locally there's one
  process, so the bus is in-memory.
- The service and the gateway can't tell which bus they have.
  [`multi-instance.test.ts`](server/src/realtime/multi-instance.test.ts) runs
  two real servers to show what breaks without Redis, and that it works with
  it.

**The client never misses or duplicates anything.**
- On every (re)connect it opens the socket *first*, then fetches the user list
  and history over HTTP.
- Its reducer **merges by id** rather than appending, so data that arrives
  twice, or in either order, gives the same state. That happens, for example,
  when the sender gets their own message from the POST response *and* from
  the socket.

### Where online status lives

Online status is **never stored in the database**. It's derived from open
WebSocket connections.
- **Locally,** it's a map in memory from each user to their open connections.
- **When hosted,** every open connection is a Redis entry with an expiry time.
  - The instance holding the connection renews it every 30 s, and it expires
    after 90 s if not renewed. So if an instance crashes, its users go offline
    on their own.
  - Two small Lua scripts make "first connection: online" and "last connection
    gone: offline" atomic, so each change is announced exactly once across
    instances.
- **Dead connections are found by the server itself.** It pings every socket
  every 15 s, and terminates any that didn't answer the previous ping. A
  closed laptop lid triggers the same "offline" path as clicking Leave.

### Data model

```sql
users    (id INTEGER PK, name TEXT, name_key TEXT UNIQUE, created_at TIMESTAMPTZ)
messages (id INTEGER PK, user_id INTEGER REFERENCES users, body TEXT, created_at TIMESTAMPTZ)
```

- **`name_key`** is the normalised name (`dj`). Its `UNIQUE` constraint is
  what decides identity, and what settles two people joining with the same
  name at the same moment.
- **History is paged by message id** ("the 50 before id X"). Postgres answers
  that by walking the primary-key index, so it stays fast however long the
  history grows.
- **Ids are `INTEGER`, not `BIGINT`.** The `pg` driver returns `BIGINT` as a
  string, and PGlite returns a number, so `INTEGER` keeps both the same.
- **Ids can have gaps.** A rejoin's skipped insert still uses up an id, and
  nothing relies on ids being contiguous.
- **The schema is created idempotently on start-up.**

---

## The scenarios

| # | Scenario | What happens | Tested by |
|---|---|---|---|
| 1 | Same user in two tabs, or on phone and laptop, then closes one | Presence counts *connections* per user, so they stay online until the last one closes. With Redis this works across instances too. | `presence.test.ts`, `gateway.test.ts`, `multi-instance.test.ts` |
| 2 | Refresh | Identity is in `localStorage`, so the page reconnects as the same user. The 5 s grace period means the brief disconnect never shows as "offline", even if the new connection lands on another instance. | `gateway.test.ts`, `multi-instance.test.ts` |
| 3 | Browser closed or network lost without a clean disconnect | The server pings every 15 s and terminates sockets that stop answering (found within 15–30 s), and that runs the normal offline path. If a whole *instance* dies, its Redis entries expire. On the client, reconnects use exponential backoff with jitter, plus an immediate retry when the browser comes back online. | `gateway.test.ts` (a client that ignores pings), `multi-instance.test.ts` (an instance cut off from Redis) |
| 4 | Two people join with the same name at the same moment | Both become **the same user**, by design: there's no password. `INSERT … ON CONFLICT DO NOTHING` followed by a *separate* `SELECT` means the `UNIQUE` constraint picks one winner, and the other request reads the winner's row. A single combined statement would read one snapshot and could return nothing in exactly this race (see [`users-repository.ts`](server/src/db/users-repository.ts)). | `users-repository.test.ts`, `chat-service.test.ts` |
| 5 | `dj` vs `DJ` vs `" DJ "` | One user. Whitespace is trimmed and collapsed, Unicode is normalised (NFKC) and the key is lowercased; the display name keeps the first spelling. The same rules run in the browser, so the join form says "You'll rejoin as DJ" before you submit. | `validation.test.ts`, `chat-service.test.ts` |
| 6 | Empty or whitespace-only messages; extremely long ones | Rejected on the server (400) and blocked in the composer, which uses the same rule from `shared/`. "Empty" includes invisible characters such as zero-width spaces. Over 2,000 characters is rejected, not cut, and length counts characters, so 😀 counts once. Control characters are rejected: Postgres refuses NUL, which would otherwise be a 500. A 2,000-character word with no spaces still wraps in the UI. | `validation.test.ts`, `api.test.ts`, `chat-service.test.ts` |
| 7 | Server restarts while users are connected | Users and messages are in Postgres. Presence is rebuilt as clients reconnect, and each gets a fresh snapshot. A "Connection lost" banner appears if reconnecting takes over 2 s. Sending still works over HTTP once the server is back, and a failed send keeps the draft. After reconnecting, the client fetches anything posted while it was away (`?after=<last id>`). | Browser tests (see below), `chat-state.test.ts` |
| 8 | History grows to 100,000 messages | The room loads the latest 50, and older pages load on demand, paged by id (never `OFFSET`). A test inserts 100,000 messages and checks Postgres's plan: it walks the primary-key index backwards instead of scanning the table. | `messages-repository.test.ts` |

**Browser checks.** Beyond the automated tests, I drove the real UI in Chrome
with Playwright: two users, and 30 checks covering the scenarios above. That
included killing the server with `SIGKILL` and restarting it, and confirming
the client caught up on a message posted while it was disconnected. It ran
against both the in-memory and Redis versions. The scripts aren't in the repo
yet ([What I'd do with more time](#what-id-do-with-more-time)). They caught
two real bugs, both written up in the decision log.

---

## Known limitations and trade-offs

- **No authentication, by design.** Any client can post as any user id. With
  auth, identity would come from a signed session cookie or token, not the
  request body.
- **No rate limiting.** One client could flood the room.
- **Retrying a send can duplicate a message.** If a POST succeeds but its
  response is lost (the network drops at exactly the wrong moment), retrying
  creates a second copy. The fix is an idempotency key: the client generates
  an id per message, and a unique constraint drops the repeat.
- **Pub/sub doesn't replay.** If an instance's Redis subscription drops
  briefly, its sockets miss what was published meanwhile. They only see it at
  their next reconnect and catch-up. Redis Streams (replay from a cursor), or
  telling clients to catch up after re-subscribing, would close that gap.
- **The browser can't see WebSocket pings,** so a client whose connection dies
  silently relies on the operating system reporting it, or on the browser's
  `online` event. An app-level heartbeat message would detect it faster.
- **Catching up by "messages after id X"** assumes ids become visible in
  order. Two inserts in flight together can commit out of order, so for a few
  milliseconds a reconnecting client could skip one.
- **A crashed instance's users take up to about 2.5 minutes to show
  offline:** the 90 s expiry plus the sweep interval. A clean disconnect or
  shutdown takes 5 s.
- **The schema is created on start-up, not by versioned migrations.** Two
  instances starting at once on an *empty* database could race; that only
  matters on the very first deploy.
- **Preview and production deployments share one database and one Redis.**
- **Names that look alike but use different alphabets** (Cyrillic `а` and
  Latin `a`) are different users.

## What I'd do with more time

1. **Sessions.** Issue a signed token on join, and stop trusting the `userId`
   in requests.
2. **Idempotency keys for sends,** so retries are always safe. Also optimistic
   rendering of your own message while it sends.
3. **Rate limiting.** Per user and per IP, in Redis, which we already have.
4. **Commit the Playwright browser tests** and run everything in CI (GitHub
   Actions) on every push, with Redis as a service container.
5. **An app-level heartbeat** from the server, so clients notice dead
   connections faster. Also a "catch up now" signal after the server's Redis
   subscription recovers.
6. **Versioned migrations** (`node-pg-migrate`), run once per deploy, and a
   Neon database branch per preview deployment.
7. **Scale work:**
   - list virtualisation once someone has paged back through thousands of
     messages;
   - paging and search for the user list;
   - per-user presence keys in Redis, if a sweep over every connection gets
     too large.
8. **Observability:** metrics for connections, fan-out latency and Redis
   errors.

## AI usage

I built this with **Claude Code** (Anthropic's coding agent) as a pair
programmer, and I want to be clear about how.

- **Milestones and review.** I worked in milestones: skeleton, data layer,
  services, real-time, UI, Redis, docs. I reviewed each one, ran the app
  myself, and made every commit by hand.
- **What Claude did.** Claude wrote most of the code, tests and documentation,
  explained its reasoning, and verified its work as it went: type checks,
  tests, local Vercel builds, browser tests and checks against production.
- **What I decided.** The main calls were mine:
  - the stack;
  - hosting on Vercel;
  - Neon rather than Turso, because I'd used it before;
  - actions over HTTP and updates over WebSocket;
  - sharing the existing Upstash database;
  - spending time on Redis once I understood the cases where Vercel creates
   multiple instances, which would break the in-memory version.
- **What I found by using the app.** The `EPIPE` errors I spotted in the
  terminal led to a real fix: React StrictMode was opening a throwaway socket.
- **Instruction files.** [`CLAUDE.md`](CLAUDE.md) holds the standing
  instructions, and [`docs/AI_PROMPT_LOG.md`](docs/AI_PROMPT_LOG.md) summarises
  each session. [`docs/DECISIONS.md`](docs/DECISIONS.md) is the decision log
  we kept as we went, including the dead ends. It's the best place to see how
  the app evolved.
