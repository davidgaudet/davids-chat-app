import express from "express";
import type {
  ErrorResponse,
  JoinResponse,
  MessagePage,
  PostMessageResponse,
  UsersResponse,
} from "@chat/shared";
import type { ChatService } from "../services/chat-service.ts";
import { idField, optionalIntegerParam, stringField } from "./parse.ts";

/**
 * The HTTP API, mounted at /api. Each route checks the request's shape, calls
 * the service, and sends back the result; all the logic lives in the service.
 * Thrown errors go to the error handler (Express 5 forwards errors from async
 * routes automatically).
 */
export function createApiRouter(chat: ChatService): express.Router {
  const router = express.Router();

  // Join by name: 201 if this created the user, 200 if it's a returning user.
  router.post("/join", async (req, res) => {
    const result: JoinResponse = await chat.join(stringField(req.body, "name"));
    res.status(result.created ? 201 : 200).json(result);
  });

  router.get("/users", async (_req, res) => {
    const body: UsersResponse = { users: await chat.listUsers() };
    res.json(body);
  });

  // History: ?before=<id> to scroll back, ?after=<id> to catch up, ?limit=<n>.
  router.get("/messages", async (req, res) => {
    const page: MessagePage = await chat.getHistory({
      before: optionalIntegerParam(req.query.before, "before"),
      after: optionalIntegerParam(req.query.after, "after"),
      limit: optionalIntegerParam(req.query.limit, "limit"),
    });
    res.json(page);
  });

  // There's no authentication (by design), so the client says who it is.
  router.post("/messages", async (req, res) => {
    const message = await chat.postMessage(
      idField(req.body, "userId"),
      stringField(req.body, "body"),
    );
    const body: PostMessageResponse = { message };
    res.status(201).json(body);
  });

  // Unknown /api paths get a JSON 404 rather than Express's HTML page.
  router.use((_req, res) => {
    const body: ErrorResponse = { error: "Not found." };
    res.status(404).json(body);
  });

  return router;
}
