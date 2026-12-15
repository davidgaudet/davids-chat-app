import express from "express";
import type { HealthResponse } from "@chat/shared";

/**
 * Builds the HTTP application (routes + middleware) without binding a port,
 * so it can be started by `index.ts` locally, wrapped by a hosting platform,
 * or exercised directly in tests.
 */
export function createApp() {
  const app = express();
  app.use(express.json({ limit: "16kb" }));

  app.get("/api/health", (_req, res) => {
    const body: HealthResponse = { ok: true };
    res.json(body);
  });

  return app;
}
