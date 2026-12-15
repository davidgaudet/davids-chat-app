import express from "express";
import type { HealthResponse } from "@chat/shared";
import type { Database } from "./db/database.ts";
import { createApiRouter } from "./http/api.ts";
import { errorHandler } from "./http/error-handler.ts";
import type { ChatService } from "./services/chat-service.ts";

export type AppDependencies = {
  db: Database;
  chat: ChatService;
};

/**
 * Builds the HTTP application (routes and middleware). Dependencies are passed
 * in rather than imported, so tests can build it on a throwaway database.
 */
export function createApp({ db, chat }: AppDependencies) {
  const app = express();
  app.disable("x-powered-by");
  // 16 KB fits the longest allowed message (2,000 characters, up to 4 bytes each) with room to spare.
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

  app.use("/api", createApiRouter(chat));
  app.use(errorHandler);
  return app;
}
