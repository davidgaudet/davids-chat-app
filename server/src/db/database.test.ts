import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./database.ts";
import { createMessagesRepository } from "./messages-repository.ts";
import { createUsersRepository } from "./users-repository.ts";

let tempRoot: string | undefined;

afterEach(async () => {
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  tempRoot = undefined;
});

describe("openDatabase", () => {
  // Spec: "Stop the app, start it again, and the user list and message history
  // are still there."
  it("keeps users and messages across a restart", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "chat-db-test-"));
    // A nested folder that doesn't exist yet, like server/data/ on a fresh checkout.
    const dataDir = path.join(tempRoot, "data", "pglite");

    const before = openDatabase({ kind: "pglite", dataDir });
    const { user } = await createUsersRepository(before).findOrCreate("Alice", "alice");
    await createMessagesRepository(before).create(user.id, "still here?");
    await before.close();

    // Opening again also re-runs the schema, which must be a no-op.
    const after = openDatabase({ kind: "pglite", dataDir });
    const users = await createUsersRepository(after).listAll();
    const history = await createMessagesRepository(after).listLatest(10);
    await after.close();

    expect(users.map((u) => u.name)).toEqual(["Alice"]);
    expect(history.messages.map((m) => m.body)).toEqual(["still here?"]);
  });
});
