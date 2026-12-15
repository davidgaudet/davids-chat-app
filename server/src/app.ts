import express from "express";
import type { HealthResponse } from "@chat/shared";
import type { Database } from "./db/database.ts";

export type AppDependencies = {
  db: Database;
};

/**
 * Builds the HTTP application (routes and middleware) without binding a port,
 * so it can be started by `index.ts` locally, handed to Vercel by `vercel.ts`,
 * or exercised directly in tests. Dependencies are passed in rather than
 * imported, so tests can supply their own.
 */
export function createApp({ db }: AppDependencies) {
  const app = express();
  app.use(express.json({ limit: "16kb" }));

  // Reports whether the server can reach its database.
  app.get("/api/health", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      const body: HealthResponse = { ok: true, database: "ok" };
      res.json(body);
    } catch (error) {
      console.error("[health] database check failed", error);
      const body: HealthResponse = { ok: false, database: "unavailable" };
      res.status(503).json(body);
    }
  });

  return app;
}
