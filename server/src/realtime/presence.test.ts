import type { ServerEvent } from "@chat/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryEventBus } from "./event-bus.ts";
import { createInMemoryPresence, type Presence } from "./presence.ts";

const GRACE_MS = 5_000;

let presence: Presence;
let published: ServerEvent[];

beforeEach(() => {
  // Fake timers make the grace period instant and the tests deterministic.
  vi.useFakeTimers();
  const events = createInMemoryEventBus();
  published = [];
  events.subscribe((event) => published.push(event));
  presence = createInMemoryPresence({ events, offlineGraceMs: GRACE_MS });
});

afterEach(async () => {
  await presence.close();
  vi.useRealTimers();
});

const online = (userId: number) => ({ type: "presence.changed", userId, online: true });
const offline = (userId: number) => ({ type: "presence.changed", userId, online: false });

describe("in-memory presence", () => {
  it("announces a user online on their first connection only", async () => {
    await presence.connect(1, "tab-a");
    await presence.connect(1, "tab-b");

    expect(published).toEqual([online(1)]);
    expect(await presence.onlineUserIds()).toEqual([1]);
  });

  // Spec scenario 1: two tabs (or a phone and a laptop), then close one.
  it("keeps a user online while any of their connections is open", async () => {
    await presence.connect(1, "laptop");
    await presence.connect(1, "phone");

    await presence.disconnect(1, "laptop");
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);

    expect(published).toEqual([online(1)]);
    expect(await presence.onlineUserIds()).toEqual([1]);
  });

  it("announces offline only after the grace period once the last connection closes", async () => {
    await presence.connect(1, "tab");
    await presence.disconnect(1, "tab");

    await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
    expect(published).toEqual([online(1)]);
    expect(await presence.onlineUserIds()).toEqual([1]); // still shown online

    await vi.advanceTimersByTimeAsync(1);
    expect(published).toEqual([online(1), offline(1)]);
    expect(await presence.onlineUserIds()).toEqual([]);
  });

  // Spec scenario 2: a page refresh closes the connection and opens a new one.
  it("announces nothing when a user reconnects within the grace period", async () => {
    await presence.connect(1, "before-refresh");
    await presence.disconnect(1, "before-refresh");
    await vi.advanceTimersByTimeAsync(GRACE_MS / 2);
    await presence.connect(1, "after-refresh");

    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);

    expect(published).toEqual([online(1)]);
    expect(await presence.onlineUserIds()).toEqual([1]);
  });

  it("tracks users independently", async () => {
    await presence.connect(1, "a");
    await presence.connect(2, "b");
    await presence.disconnect(1, "a");
    await vi.advanceTimersByTimeAsync(GRACE_MS);

    expect(published).toEqual([online(1), online(2), offline(1)]);
    expect(await presence.onlineUserIds()).toEqual([2]);
  });

  it("ignores a disconnect for a connection it never saw", async () => {
    await presence.connect(1, "real");
    await presence.disconnect(1, "unknown");
    await vi.advanceTimersByTimeAsync(GRACE_MS);

    expect(published).toEqual([online(1)]);
  });
});
