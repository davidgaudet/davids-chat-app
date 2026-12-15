import { LIMITS } from "@chat/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { join, post, startTestServer, type TestServer } from "../testing/test-server.ts";

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer();
});
afterEach(() => server.close());

/** Sends a request with a JSON body (or a raw string body) and returns status plus parsed JSON. */
async function request(method: string, path: string, body?: unknown) {
  const res = await fetch(`${server.baseUrl}${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/join", () => {
  it("creates a new user (201), then rejoins them whatever the case or spacing (200)", async () => {
    const first = await request("POST", "/api/join", { name: "DJ" });
    const again = await request("POST", "/api/join", { name: "  dj " });

    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.json.user).toEqual(first.json.user);
  });

  it("returns 400 with a readable message for an invalid name", async () => {
    expect(await request("POST", "/api/join", { name: "   " })).toEqual({
      status: 400,
      json: { error: "Enter a name." },
    });
  });

  it("returns 400 when the name is missing or not a string", async () => {
    expect((await request("POST", "/api/join", {})).status).toBe(400);
    expect((await request("POST", "/api/join", { name: 42 })).status).toBe(400);
  });
});

describe("GET /api/users", () => {
  it("lists everyone who has ever joined", async () => {
    await join(server.baseUrl, "bob");
    await join(server.baseUrl, "Alice");

    const { json } = await request("GET", "/api/users");

    expect((json.users as { name: string }[]).map((u) => u.name)).toEqual(["Alice", "bob"]);
  });
});

describe("POST /api/messages", () => {
  it("stores the message and returns it (201)", async () => {
    const alice = await join(server.baseUrl, "Alice");

    const { status, json } = await request("POST", "/api/messages", { userId: alice.id, body: " hi " });

    expect(status).toBe(201);
    expect(json.message).toMatchObject({ userId: alice.id, authorName: "Alice", body: "hi" });
  });

  it("returns 400 for an empty or overlong message", async () => {
    const alice = await join(server.baseUrl, "Alice");
    const tooLong = "x".repeat(LIMITS.messageMaxLength + 1);

    expect((await request("POST", "/api/messages", { userId: alice.id, body: "  " })).status).toBe(400);
    expect((await request("POST", "/api/messages", { userId: alice.id, body: tooLong })).status).toBe(400);
  });

  it("returns 404 for a user that doesn't exist", async () => {
    expect(await request("POST", "/api/messages", { userId: 123, body: "hi" })).toEqual({
      status: 404,
      json: { error: "No user with id 123." },
    });
  });

  it("returns 400, not a database error, for ids that can't exist", async () => {
    for (const userId of ["1", -1, 1.5, 99_999_999_999]) {
      expect((await request("POST", "/api/messages", { userId, body: "hi" })).status).toBe(400);
    }
  });
});

describe("GET /api/messages", () => {
  it("returns the latest page, and older pages with ?before=", async () => {
    const alice = await join(server.baseUrl, "Alice");
    for (const body of ["one", "two", "three"]) await post(server.baseUrl, alice.id, body);

    const latest = await request("GET", "/api/messages?limit=2");
    const older = await request("GET", "/api/messages?before=2");

    expect(latest.json).toMatchObject({ messages: [{ body: "two" }, { body: "three" }], hasMore: true });
    expect(older.json).toMatchObject({ messages: [{ body: "one" }], hasMore: false });
  });

  it("returns 400 for malformed or out-of-range parameters", async () => {
    for (const query of ["before=abc", "limit=-1", "before=1&after=1", "before=99999999999"]) {
      expect((await request("GET", `/api/messages?${query}`)).status).toBe(400);
    }
  });
});

describe("errors", () => {
  it("returns 400 for malformed JSON and 413 for an oversized body", async () => {
    expect(await request("POST", "/api/join", "{not json")).toEqual({
      status: 400,
      json: { error: "Malformed request." },
    });
    const huge = JSON.stringify({ name: "x".repeat(20_000) });
    expect((await request("POST", "/api/join", huge)).status).toBe(413);
  });

  it("returns a JSON 404 for unknown API paths", async () => {
    expect(await request("GET", "/api/nope")).toEqual({ status: 404, json: { error: "Not found." } });
  });
});
