import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createUsersRepository } from "./users-repository.ts";
import { openTestDatabase, resetDatabase } from "./test-helpers.ts";

const db = openTestDatabase();
const users = createUsersRepository(db);

beforeEach(() => resetDatabase(db));
afterAll(() => db.close());

describe("UsersRepository.findOrCreate", () => {
  it("creates a user the first time a name key is seen", async () => {
    const { user, created } = await users.findOrCreate("DJ", "dj");

    expect(created).toBe(true);
    expect(user).toMatchObject({ id: 1, name: "DJ" });
    expect(new Date(user.createdAt).toISOString()).toBe(user.createdAt);
  });

  it("returns the existing user for a known name key, keeping the first display name", async () => {
    const first = await users.findOrCreate("DJ", "dj");
    const again = await users.findOrCreate("dj", "dj");

    expect(again.created).toBe(false);
    expect(again.user).toEqual(first.user);
  });

  // Scenario 4: two people join with the same name at the same moment.
  // PGlite runs queries one at a time, so this checks the logic rather than
  // true database concurrency. On Postgres, the UNIQUE constraint on name_key
  // is what guarantees a single winner.
  it("creates exactly one user when the same name joins several times at once", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => users.findOrCreate("DJ", "dj")),
    );

    expect(new Set(results.map((r) => r.user.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await users.listAll()).toHaveLength(1);
  });
});

describe("UsersRepository.listAll", () => {
  it("lists every user ordered by name key", async () => {
    await users.findOrCreate("charlie", "charlie");
    await users.findOrCreate("Alice", "alice");
    await users.findOrCreate("bob", "bob");

    const names = (await users.listAll()).map((u) => u.name);

    expect(names).toEqual(["Alice", "bob", "charlie"]);
  });
});
