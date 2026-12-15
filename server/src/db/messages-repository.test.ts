import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "../errors.ts";
import { createMessagesRepository } from "./messages-repository.ts";
import { createUsersRepository } from "./users-repository.ts";
import { openTestDatabase, resetDatabase } from "./test-helpers.ts";

const db = openTestDatabase();
const users = createUsersRepository(db);
const messages = createMessagesRepository(db);

let authorId: number;

beforeEach(async () => {
  await resetDatabase(db);
  authorId = (await users.findOrCreate("Alice", "alice")).user.id;
});
afterAll(() => db.close());

/** Posts messages "m1" … "mN" in order. */
async function postMessages(count: number): Promise<void> {
  for (let i = 1; i <= count; i++) await messages.create(authorId, `m${i}`);
}

describe("MessagesRepository.create", () => {
  it("stores a message and returns it with its author's name and a timestamp", async () => {
    const message = await messages.create(authorId, "hello");

    expect(message).toMatchObject({ id: 1, userId: authorId, authorName: "Alice", body: "hello" });
    expect(new Date(message.createdAt).toISOString()).toBe(message.createdAt);
  });

  it("rejects a message from a user that doesn't exist with NotFoundError", async () => {
    await expect(messages.create(999, "hello")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects an empty body, even if the service layer were bypassed", async () => {
    await expect(messages.create(authorId, "")).rejects.toThrow();
  });
});

describe("MessagesRepository paging", () => {
  it("returns an empty page when there is no history", async () => {
    expect(await messages.listLatest(10)).toEqual({ messages: [], hasMore: false });
  });

  it("returns the newest messages, oldest first, and says whether older ones exist", async () => {
    await postMessages(5);

    const page = await messages.listLatest(3);

    expect(page.messages.map((m) => m.body)).toEqual(["m3", "m4", "m5"]);
    expect(page.hasMore).toBe(true);
  });

  it("pages back through the whole history with no gaps or repeats", async () => {
    await postMessages(25);

    const seen: string[] = [];
    let page = await messages.listLatest(10);
    seen.unshift(...page.messages.map((m) => m.body));
    while (page.hasMore) {
      page = await messages.listBefore(page.messages[0]!.id, 10);
      seen.unshift(...page.messages.map((m) => m.body));
    }

    expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => `m${i + 1}`));
  });

  // Used to catch up after a reconnect (scenario 7).
  it("returns the messages after a given id, oldest first", async () => {
    await postMessages(5);

    const page = await messages.listAfter(2, 2);

    expect(page.messages.map((m) => m.body)).toEqual(["m3", "m4"]);
    expect(page.hasMore).toBe(true);
  });
});

// Scenario 8: the history grows to 100,000 messages. Timing assertions would
// be flaky, so instead check the reason it stays fast: Postgres answers a
// history page by walking the primary key index rather than scanning or
// sorting the whole table.
describe("MessagesRepository at 100,000 messages", () => {
  it("reads a page of history through the primary key index", { timeout: 60_000 }, async () => {
    await db.query(
      `INSERT INTO messages (user_id, body)
       SELECT $1, 'message ' || n FROM generate_series(1, 100000) AS n`,
      [authorId],
    );
    await db.query("ANALYZE messages");

    const page = await messages.listBefore(50_001, 50);
    expect(page.messages[0]!.body).toBe("message 49951");
    expect(page.messages.at(-1)!.body).toBe("message 50000");

    const plan = await db.query<{ "QUERY PLAN": string }>(
      `EXPLAIN SELECT m.id FROM messages m JOIN users u ON u.id = m.user_id
       WHERE m.id < 50001 ORDER BY m.id DESC LIMIT 51`,
    );
    const planText = plan.map((row) => row["QUERY PLAN"]).join("\n");
    expect(planText).toMatch(/Index Scan Backward using messages_pkey/);
    expect(planText).not.toMatch(/Seq Scan on messages/);
  });
});
