import { LIMITS, type ServerEvent } from "@chat/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createMessagesRepository } from "../db/messages-repository.ts";
import { openTestDatabase, resetDatabase } from "../db/test-helpers.ts";
import { createUsersRepository } from "../db/users-repository.ts";
import { NotFoundError, ValidationError } from "../errors.ts";
import { createInMemoryEventBus } from "../realtime/event-bus.ts";
import { createChatService, HISTORY_PAGE_SIZE } from "./chat-service.ts";

const db = openTestDatabase();
const events = createInMemoryEventBus();
const chat = createChatService({
  users: createUsersRepository(db),
  messages: createMessagesRepository(db),
  events,
});

/** Every event the service has published since the current test started. */
let published: ServerEvent[] = [];
events.subscribe((event) => published.push(event));

beforeEach(async () => {
  await resetDatabase(db);
  published = [];
});
afterAll(() => db.close());

/** Inserts `count` messages ("m1" … "mN") straight into the database. Much faster than posting each one. */
async function seedMessages(userId: number, count: number): Promise<void> {
  await db.query(
    `INSERT INTO messages (user_id, body)
     SELECT $1, 'm' || n FROM generate_series(1, $2::int) AS n`,
    [userId, count],
  );
}

describe("join", () => {
  it("creates a new user with a cleaned-up display name, and announces them", async () => {
    const { user, created } = await chat.join("  Mary   Jane ");

    expect(created).toBe(true);
    expect(user.name).toBe("Mary Jane");
    expect(published).toEqual([{ type: "user.created", user }]);
  });

  // Spec scenario 5, end to end: the name rules plus the database lookup.
  it("rejoins as the same user whatever the case or surrounding whitespace", async () => {
    const first = await chat.join("DJ");
    const second = await chat.join(" dj ");

    expect(second.created).toBe(false);
    expect(second.user).toEqual(first.user);
    expect(second.user.name).toBe("DJ"); // the first spelling sticks
    expect(published).toHaveLength(1); // only the first join is news
  });

  // Spec scenario 4, end to end.
  it("makes one user when differently-typed versions of a name join at once", async () => {
    const results = await Promise.all(["DJ", "dj", " Dj "].map((name) => chat.join(name)));

    expect(new Set(results.map((r) => r.user.id)).size).toBe(1);
    expect(await chat.listUsers()).toHaveLength(1);
  });

  it("rejects an invalid name with ValidationError and creates no user", async () => {
    await expect(chat.join("   ")).rejects.toBeInstanceOf(ValidationError);
    await expect(chat.join("x".repeat(LIMITS.nameMaxLength + 1))).rejects.toThrow(
      `at most ${LIMITS.nameMaxLength} characters`,
    );

    expect(await chat.listUsers()).toEqual([]);
  });
});

describe("postMessage", () => {
  it("stores the cleaned-up message and returns it with its author", async () => {
    const { user } = await chat.join("Alice");

    const message = await chat.postMessage(user.id, "  hello\r\nworld  ");

    expect(message).toMatchObject({ userId: user.id, authorName: "Alice", body: "hello\nworld" });
    expect((await chat.getHistory()).messages).toEqual([message]);
    expect(published.at(-1)).toEqual({ type: "message.created", message });
  });

  // Spec scenario 6.
  it("rejects empty and overlong messages with ValidationError and stores nothing", async () => {
    const { user } = await chat.join("Alice");

    await expect(chat.postMessage(user.id, " \n ")).rejects.toBeInstanceOf(ValidationError);
    await expect(
      chat.postMessage(user.id, "x".repeat(LIMITS.messageMaxLength + 1)),
    ).rejects.toBeInstanceOf(ValidationError);

    expect((await chat.getHistory()).messages).toEqual([]);
    expect(published.filter((e) => e.type === "message.created")).toEqual([]);
  });

  it("rejects a message from an unknown user with NotFoundError", async () => {
    await expect(chat.postMessage(12345, "hello")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("getHistory", () => {
  it("returns the latest page by default, oldest first", async () => {
    const { user } = await chat.join("Alice");
    await seedMessages(user.id, HISTORY_PAGE_SIZE.default + 10);

    const page = await chat.getHistory();

    expect(page.messages).toHaveLength(HISTORY_PAGE_SIZE.default);
    expect(page.messages[0]!.body).toBe("m11");
    expect(page.messages.at(-1)!.body).toBe(`m${HISTORY_PAGE_SIZE.default + 10}`);
    expect(page.hasMore).toBe(true);
  });

  it("caps an oversized limit at the maximum page size", async () => {
    const { user } = await chat.join("Alice");
    await seedMessages(user.id, HISTORY_PAGE_SIZE.max + 5);

    const page = await chat.getHistory({ limit: 10_000 });

    expect(page.messages).toHaveLength(HISTORY_PAGE_SIZE.max);
  });

  it("pages backwards with `before` and catches up with `after`", async () => {
    const { user } = await chat.join("Alice");
    await seedMessages(user.id, 10);

    const older = await chat.getHistory({ before: 4, limit: 10 });
    const newer = await chat.getHistory({ after: 8 });

    expect(older.messages.map((m) => m.body)).toEqual(["m1", "m2", "m3"]);
    expect(older.hasMore).toBe(false);
    expect(newer.messages.map((m) => m.body)).toEqual(["m9", "m10"]);
  });

  it.each([
    ["a zero limit", { limit: 0 }],
    ["a fractional limit", { limit: 1.5 }],
    ["a negative cursor", { before: -1 }],
    ["both cursors at once", { before: 5, after: 1 }],
  ])("rejects %s with ValidationError", async (_label, query) => {
    await expect(chat.getHistory(query)).rejects.toBeInstanceOf(ValidationError);
  });
});
