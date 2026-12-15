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
