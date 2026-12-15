import { randomUUID } from "node:crypto";
import type { ServerEvent } from "@chat/shared";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "../db/database.ts";
import { openTestDatabase } from "../db/test-helpers.ts";
import { redisAvailable, startTestRedis, testRedisBackend, type TestRedis } from "../testing/redis-test-server.ts";
import {
  connectClient,
  join,
  post,
  sleep,
  startTestServer,
  TEST_REDIS_PRESENCE_TIMING,
  TEST_TIMING,
  type TestClient,
  type TestServer,
} from "../testing/test-server.ts";
import { createInMemoryBackend, type RealtimeBackend } from "./backend.ts";
import { createRedisEventBus } from "./redis-event-bus.ts";
import { createRedisPresence } from "./redis-presence.ts";

/**
 * The server running as two instances at once, as Vercel may run it. Each
 * instance is a complete server with its own sockets, and they share one
 * database (as every Vercel instance shares Neon). What differs is whether
 * they share real-time state.
 */

let db: Database;
let servers: TestServer[] = [];
let clients: TestClient[] = [];

async function startInstance(backend: RealtimeBackend): Promise<TestServer> {
  const server = await startTestServer({ db, backend });
  servers.push(server);
  return server;
}

async function connect(server: TestServer, userId?: number): Promise<TestClient> {
  const client = await connectClient(server.wsUrl, { userId });
  clients.push(client);
  return client;
}

beforeEach(() => {
  db = openTestDatabase();
});

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await Promise.all(servers.map((server) => server.close()));
  await db.close();
  clients = [];
  servers = [];
});

const isMessage = (id: number) => (e: ServerEvent) => e.type === "message.created" && e.message.id === id;
const isPresence = (userId: number, online: boolean) => (e: ServerEvent) =>
  e.type === "presence.changed" && e.userId === userId && e.online === online;
const snapshotOf = async (client: TestClient) => {
  const event = await client.waitFor((e) => e.type === "presence.snapshot");
  return event.type === "presence.snapshot" ? [...event.onlineUserIds].sort() : [];
};
const afterGracePeriod = () => sleep(TEST_TIMING.offlineGraceMs * 3);

describe("two instances, each with its own in-memory state (the app before Redis)", () => {
  it("loses live updates between instances: this is why Redis is needed", async () => {
    const a = await startInstance(createInMemoryBackend({ offlineGraceMs: TEST_TIMING.offlineGraceMs }));
    const b = await startInstance(createInMemoryBackend({ offlineGraceMs: TEST_TIMING.offlineGraceMs }));
    const alice = await join(a.baseUrl, "Alice");
    const bob = await join(b.baseUrl, "Bob");
    const aliceOnA = await connect(a, alice.id);
    const bobOnB = await connect(b, bob.id);

    // Bob's POST lands on instance B. It's saved, and B's own sockets get it...
    const message = await post(b.baseUrl, bob.id, "can anyone see this?");
    await bobOnB.waitFor(isMessage(message.id));
    // ...but instance A never hears about it, so Alice doesn't see it live.
    await sleep(300);
    expect(aliceOnA.events.some(isMessage(message.id))).toBe(false);

    // Presence is split too: a visitor on A sees Bob as offline, though he's connected (to B).
    expect(await snapshotOf(await connect(a))).toEqual([alice.id]);
  });
});

describe("two instances sharing one state (what Redis provides, simulated in memory)", () => {
  it("delivers messages and presence across instances", async () => {
    const shared = createInMemoryBackend({ offlineGraceMs: TEST_TIMING.offlineGraceMs });
    const a = await startInstance(shared);
    const b = await startInstance(shared);
    const alice = await join(a.baseUrl, "Alice");
    const bob = await join(b.baseUrl, "Bob");
    const aliceOnA = await connect(a, alice.id);
    await connect(b, bob.id);

    const message = await post(b.baseUrl, bob.id, "now you can");

    await aliceOnA.waitFor(isMessage(message.id));
    expect(await snapshotOf(await connect(a))).toEqual([alice.id, bob.id].sort());
  });
});

describe.skipIf(!redisAvailable)("two instances sharing real Redis", () => {
  let redis: TestRedis;
  let keyPrefix: string;

  beforeAll(async () => {
    redis = await startTestRedis();
  });
  afterAll(() => redis.stop());
  beforeEach(() => {
    keyPrefix = `test:${randomUUID()}:`; // both instances use it; other tests don't
  });

  const startRedisInstance = () => startInstance(testRedisBackend(redis.url, keyPrefix));

  it("delivers a message posted on one instance to sockets on the other", async () => {
    const a = await startRedisInstance();
    const b = await startRedisInstance();
    const alice = await join(a.baseUrl, "Alice");
    const bob = await join(b.baseUrl, "Bob");
    const aliceOnA = await connect(a, alice.id);
    const lobbyOnA = await connect(a);
    await connect(b, bob.id);

    const message = await post(b.baseUrl, bob.id, "hello across instances");

    await aliceOnA.waitFor(isMessage(message.id));
    await lobbyOnA.waitFor(isMessage(message.id));
  });

  it("shows who is online on every instance, wherever they connected", async () => {
    const a = await startRedisInstance();
    const b = await startRedisInstance();
    const alice = await join(a.baseUrl, "Alice");
    const bob = await join(b.baseUrl, "Bob");
    await connect(a, alice.id);
    await connect(b, bob.id);

    expect(await snapshotOf(await connect(a))).toEqual([alice.id, bob.id].sort());
    expect(await snapshotOf(await connect(b))).toEqual([alice.id, bob.id].sort());
  });

  // Spec scenario 1, with the laptop and phone on different instances.
  it("keeps a user online while they still have a connection on another instance", async () => {
    const a = await startRedisInstance();
    const b = await startRedisInstance();
    const alice = await join(a.baseUrl, "Alice");
    const lobby = await connect(b);
    const laptopOnA = await connect(a, alice.id);
    await connect(b, alice.id); // phone
    await lobby.waitFor(isPresence(alice.id, true));

    await laptopOnA.close();
    await afterGracePeriod();

    expect(lobby.events.some(isPresence(alice.id, false))).toBe(false);
  });

  // Spec scenario 2, where the reloaded page lands on a different instance.
  it("doesn't flicker a user offline when a refresh reconnects to a different instance", async () => {
    const a = await startRedisInstance();
    const b = await startRedisInstance();
    const alice = await join(a.baseUrl, "Alice");
    const lobby = await connect(b);
    const beforeRefresh = await connect(a, alice.id);
    await lobby.waitFor(isPresence(alice.id, true));

    await beforeRefresh.close();
    await connect(b, alice.id);
    await afterGracePeriod();

    expect(lobby.events.filter((e) => e.type === "presence.changed" && e.userId === alice.id)).toEqual([
      { type: "presence.changed", userId: alice.id, online: true },
    ]);
  });

  it("takes the users of an instance that can't reach Redis (e.g. crashed) offline once their entries expire", async () => {
    // Instance A is built by hand so the test can cut its Redis connections,
    // which is what a crash or network partition looks like to everyone else:
    // A stops renewing its entries and can't clean up.
    const commands = new Redis(redis.url);
    const subscriber = new Redis(redis.url);
    const events = createRedisEventBus({ publisher: commands, subscriber, channel: `${keyPrefix}events` });
    const presence = createRedisPresence({
      redis: commands,
      events,
      keyPrefix,
      offlineGraceMs: TEST_TIMING.offlineGraceMs,
      ...TEST_REDIS_PRESENCE_TIMING,
    });
    const a = await startInstance({ kind: "redis", events, presence, close: () => presence.close() });
    const b = await startRedisInstance();
    const alice = await join(a.baseUrl, "Alice");
    const lobbyOnB = await connect(b);
    await connect(a, alice.id);
    await lobbyOnB.waitFor(isPresence(alice.id, true));

    const quiet = vi.spyOn(console, "error").mockImplementation(() => {}); // A's failed renewals
    commands.disconnect();
    subscriber.disconnect();

    // B's sweep notices A's entries have expired and announces Alice offline.
    await lobbyOnB.waitFor(isPresence(alice.id, false), TEST_REDIS_PRESENCE_TIMING.connectionTtlMs * 5);
    quiet.mockRestore();
  });
});
