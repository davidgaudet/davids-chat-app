# CLAUDE.md

Instructions for AI coding assistants (Claude Code) working in this repo. It is
committed on purpose: the exercise asks candidates to include their AI prompt
files.

## The task

A take-home exercise: a small real-time chat app. Reviewers grade
functionality, correctness and design clarity, not visual design. They look at:

- separation of concerns: UI, application logic, data access
- how the UI is broken into reusable pieces
- how one event fans out to every connected client
- how the edge cases below are handled

### Requirements

- On load: a list of every user who has ever joined, each with live
  online/offline status.
- Join by name only, no auth. A new name creates a user; an existing name
  rejoins as that user. Everyone shares one room.
- In the room: all past messages (author and timestamp), all users with their
  status, and a way to send messages.
- Updates are live, with no refresh, for both messages and presence.
- Users and messages survive a restart. Online status is never persisted: it
  is derived from who is connected right now.

### Edge cases (handle each, or document it in the README)

1. The same user in two tabs or on two devices, who then closes one.
2. A page refresh.
3. A browser closed, or the network lost, without a clean disconnect.
4. Two people joining with the same name at the same moment.
5. Names that differ only by case or surrounding whitespace: `dj`, `DJ`, `" DJ "`.
6. Empty or whitespace-only messages; extremely long messages.
7. The server restarting while users are connected.
8. Chat history growing to 100,000 messages.

### Out of scope

Auth, direct messages, multiple rooms, editing or deleting messages, typing
indicators, read receipts, uploads, visual design. A few meaningful tests are
wanted, not full coverage.

## How we work

- Build one milestone at a time. Stop after each one so the author can review
  it and commit.
- Never run `git commit` or `git push`. The author makes every commit.
- At the end of each milestone, explain the key decisions. Record lasting ones
  in `docs/DECISIONS.md`.
- Write code the author can explain line by line: clear names, small modules,
  no clever abstractions.

## Stack and layout

pnpm workspace, TypeScript everywhere, Node 22 or later.

- `shared/`: input limits and wire-protocol types, used by both sides.
- `server/`: Node, Express for HTTP, `ws` for WebSockets, Postgres for
  storage (PGlite locally and in tests, Neon when hosted).
- `client/`: React and Vite. In development, Vite proxies `/api`, including
  the WebSocket at `/api/ws`, to the server on port 3001.

## Deployment (Vercel)

- `vercel.json` defines two Vercel Services: `web` (the Vite site in
  `client/`) and `api` (the Express server in `server/`). Requests to `/api/*`
  go to `api`; everything else goes to `web`.
- Vercel's entry for the server is `server/src/vercel.ts`, which exports the
  HTTP server without listening. Vercel's build compiles it, its `.ts`
  imports and `@chat/shared`. `src/index.ts` is the local-development entry
  and is not deployed.
- To check a Vercel build without deploying, copy the committed files into a
  scratch folder (`git archive HEAD | tar -x -C <dir>`). Add a placeholder
  `.vercel/project.json` containing
  `{"projectId":"x","orgId":"x","settings":{"framework":"services"}}`, then
  run `vercel build --yes`. The output lands in `.vercel/output/services/`.
- Never keep the source of truth for presence or fan-out in one process's
  memory when hosted. Instances come and go, and Vercel closes WebSockets
  when the function reaches its time limit.

## Architecture rules

- The server has three layers: transport (HTTP routes, WebSocket gateway),
  services (application logic) and repositories (SQL). Transport never runs
  SQL; repositories know nothing about sockets or HTTP.
- Online status comes from open connections. It is never stored in the
  database.
- Event fan-out and presence sit behind interfaces, because on Vercel the
  server runs as several instances. In-memory versions serve local development
  and tests; Redis versions serve the hosted app.
- The server is the authority on validation; client-side checks are only for
  user feedback. Limits live in `shared/`.
- Relative imports include the `.ts` extension. Use no TypeScript-only runtime
  syntax such as enums or namespaces (`erasableSyntaxOnly` is on).

## Services and validation

- `shared/src/validation.ts` holds the input rules as pure functions returning
  `{ ok, value | error }`. The server enforces them; the client reuses them for
  feedback.
- `server/src/services/chat-service.ts` holds the application logic: join,
  post, list users, read history. It depends only on repository interfaces,
  and never on HTTP, sockets or SQL.
- `server/src/errors.ts`: `ValidationError` (HTTP 400; the message is safe to
  show users) and `NotFoundError` (404). Anything else is a 500 with the
  details only logged.

## Real-time and HTTP

- `shared/src/protocol.ts` defines the wire protocol: HTTP request and
  response shapes, `ServerEvent` (pushed over the WebSocket) and `WS_CLOSE`
  codes. Actions go over HTTP; the socket only pushes.
- `server/src/server.ts` is the composition root: it builds repositories,
  service, event bus, presence, HTTP app and gateway, and wires them together.
- `server/src/realtime/`:
  - `event-bus.ts`: publish and subscribe.
  - `presence.ts`: online = at least one open connection, with a grace period
    before announcing offline.
  - `gateway.ts`: a socket registry per instance, fan-out, and a ping
    heartbeat.
  - `backend.ts` picks the in-memory versions (one process: local
    development, tests) or the Redis versions (`redis-event-bus.ts`,
    `redis-presence.ts`) when `REDIS_URL` is set (Vercel, several
    instances). Redis keys and the channel are prefixed `davids-chat:`
    because the Upstash database is shared with another project.
- `server/src/http/`: `api.ts` (routes), `parse.ts` (request-shape checks),
  `error-handler.ts` (ValidationError -> 400, NotFoundError -> 404, body-parser
  4xx, else 500).
- Every id from outside goes through `server/src/ids.ts` (Postgres INTEGER
  range).
- Tests: `server/src/testing/test-server.ts` starts the real server on a
  random port, with in-memory PGlite and millisecond timings, and provides a
  WebSocket test client. `testing/redis-test-server.ts` starts a throwaway
  `redis-server`. Redis tests use `describe.skipIf(!redisAvailable)`, so
  machines without Redis just skip them. Never point tests at the real
  `REDIS_URL`.

## Client

- `client/src/api.ts` is the only code that calls HTTP. `hooks/use-chat-socket.ts`
  is the only code that touches the WebSocket (it reconnects with backoff).
  `hooks/use-chat.ts` owns state, sync and actions.
- `components/` are presentational: props in, callbacks out, no network.
- `state/chat-state.ts` is a pure reducer that merges by id (the same data in
  any order, or twice, gives the same state). Unit tests are alongside it.
  Sync rule: socket open first, then HTTP fetches.
- Identity lives in `localStorage` (`state/identity.ts`), shared by every tab.

## Data layer

- `server/src/db/`: `database.ts` (a `query` function, with Postgres and
  PGlite versions), `schema.ts` (idempotent `CREATE TABLE IF NOT EXISTS`, run
  on open), and one repository per table. Repositories hold all the SQL.
- Tests use in-memory PGlite (`memory://`): one database per test file,
  emptied before each test with `resetDatabase`.
- Never run tests against `DATABASE_URL`; it is the production database.

## Documentation

- `README.md` is the submission document. Keep its scenario table, test counts
  and limitations in step with the code.
- `docs/DECISIONS.md` is append-only. Record new decisions as new entries, and
  mark replaced ones as superseded rather than editing them away.
- `docs/AI_PROMPT_LOG.md` summarises each session. The author edits it.

## Commands

```sh
pnpm install     # install every workspace
pnpm dev         # server on :3001 and client on :5173; open http://localhost:5173
pnpm typecheck   # tsc in every workspace
pnpm test        # tests in every workspace
```
