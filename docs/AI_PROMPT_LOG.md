# AI prompt log

The exercise welcomes AI use and asks for the prompts to be included. This app
was built with Claude Code. Its standing instructions are in
[`CLAUDE.md`](../CLAUDE.md). This log summarises each working session: what was
asked, and what the author decided.

## Session 1: requirements review and scaffold

2026-12-15

- **Asked:** read the exercise PDF; review the Vercel WebSocket chat template
  (deployed earlier while researching) as a reference; start a fresh project.
- **Author's decisions:**
  - Stack: Node with `ws`, React with Vite, SQLite. The other options offered
    were Next.js with a custom server, and Socket.IO.
  - Host on Vercel so interviewers can try the app.
  - The author makes every commit by hand.
  - Build one milestone at a time, with a review after each.
- **Built:** milestone 1, the workspace scaffold. See decisions 001 to 005 in
  [`DECISIONS.md`](DECISIONS.md).
- **Asked next:** Author also asked why Turso, since they had used Neon Postgres before.
- **Author's decisions:**
  - Switch from Turso to Neon, using PGlite locally (decision 006).
- **Built:** a test deploy to Vercel. The first deploy failed; the cause was
  reproduced locally and fixed (decisions 007 and 008).

## Milestones 2 to 4: data layer, services, real-time

2026-12-15

- **Asked:** build each milestone, then review and commit it before moving on.
- **Author's decisions:**
  - Let Claude add a Neon database through the Vercel Marketplace.
  - Actions over HTTP, live updates over a WebSocket.
  - Allow test users and messages to be created in production to verify it.
- **Built:** repositories and schema (decision 009), validation and the chat
  service (010), and the HTTP API, WebSocket gateway, event bus and presence
  (011), each with tests.

## Milestone 5: the UI

2026-12-15

- **Asked:** build the UI. The author then reported `ws proxy error: write
  EPIPE` lines in the terminal after trying it locally.
- **Built:** the lobby and chat room (decision 012). The EPIPE errors were
  traced to React StrictMode opening a throwaway socket, measured before and
  after the fix, and recorded in 012.

## Milestone 6: Redis

2026-12-15

- **Asked:** why Redis is needed. Is it for scale, or for edge cases like
  simultaneous messages? Claude explained that it's about the server running
  as several instances, not about load or simultaneous writes.
- **Author's decisions:**
  - Add Redis.
  - Share the existing Upstash database rather than replace it or pay for a
    second one.
  - Install Redis locally with Homebrew for tests.
- **Built:** the Redis event bus and presence, and tests that run two server
  instances side by side (decision 013).

## Milestone 7: README and polish

2026-12-15

- **Asked:** check production, then write the README and polish.
- **Built:** the README; screenshots; a loading state for the user list; the
  supported Node versions in `package.json`. The setup steps were checked in a
  fresh copy, with and without Redis installed.
