import { WS_CLOSE, type ServerEvent } from "@chat/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInMemoryBackend, type RealtimeBackend } from "./backend.ts";
import { redisAvailable, startTestRedis, testRedisBackend, type TestRedis } from "../testing/redis-test-server.ts";
import {
  connectClient,
  join,
  post,
  sleep,
  startTestServer,
  TEST_TIMING,
  type TestClient,
  type TestServer,
} from "../testing/test-server.ts";

/**
 * The same scenarios run against both backends: the Redis versions must keep
 * exactly the promises the in-memory versions make.
 */
describe("with the in-memory backend", () => {
  defineGatewayTests(() => createInMemoryBackend({ offlineGraceMs: TEST_TIMING.offlineGraceMs }));
});

describe.skipIf(!redisAvailable)("with the Redis backend", () => {
  let redis: TestRedis;
  beforeAll(async () => {
    redis = await startTestRedis();
  });
  afterAll(() => redis.stop());

  defineGatewayTests(() => testRedisBackend(redis.url));
});

function defineGatewayTests(makeBackend: () => RealtimeBackend): void {
  let server: TestServer;
  const clients: TestClient[] = [];

  /** Connects a client that is closed automatically after the test. */
  async function connect(options: Parameters<typeof connectClient>[1] = {}): Promise<TestClient> {
    const client = await connectClient(server.wsUrl, options);
    clients.push(client);
    return client;
  }

  beforeEach(async () => {
    server = await startTestServer({ backend: makeBackend() });
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
    await server.close();
  });

  const isPresence = (userId: number, online: boolean) => (event: ServerEvent) =>
    event.type === "presence.changed" && event.userId === userId && event.online === online;

  /** Long enough for any pending "offline" announcement to have fired. */
  const afterGracePeriod = () => sleep(TEST_TIMING.offlineGraceMs * 3);

  describe("fan-out", () => {
    it("delivers a posted message to every connected client, including watch-only ones", async () => {
      const alice = await join(server.baseUrl, "Alice");
      const bob = await join(server.baseUrl, "Bob");
      const aliceSocket = await connect({ userId: alice.id });
      const bobSocket = await connect({ userId: bob.id });
      const lobby = await connect(); // not joined, just watching

      const message = await post(server.baseUrl, alice.id, "hello everyone");

      for (const client of [aliceSocket, bobSocket, lobby]) {
        await expect(
          client.waitFor((e) => e.type === "message.created" && e.message.id === message.id),
        ).resolves.toEqual({ type: "message.created", message });
      }
    });

    it("tells everyone when a brand-new user joins", async () => {
      const lobby = await connect();

      const carol = await join(server.baseUrl, "Carol");

      await expect(lobby.waitFor((e) => e.type === "user.created")).resolves.toEqual({
        type: "user.created",
        user: carol,
      });
    });
  });

  describe("presence", () => {
    it("sends who is online as soon as a client connects", async () => {
      const alice = await join(server.baseUrl, "Alice");
      await connect({ userId: alice.id });

      const lobby = await connect();

      await expect(lobby.waitFor((e) => e.type === "presence.snapshot")).resolves.toEqual({
        type: "presence.snapshot",
        onlineUserIds: [alice.id],
      });
    });

    it("doesn't count a watch-only client as anyone being online", async () => {
      await connect();
      const lobby = await connect();

      await expect(lobby.waitFor((e) => e.type === "presence.snapshot")).resolves.toEqual({
        type: "presence.snapshot",
        onlineUserIds: [],
      });
    });

    // Spec scenario 1.
    it("keeps a user online until their last tab closes", async () => {
      const alice = await join(server.baseUrl, "Alice");
      const lobby = await connect();
      const tab1 = await connect({ userId: alice.id });
      const tab2 = await connect({ userId: alice.id });
      await lobby.waitFor(isPresence(alice.id, true));

      await tab1.close();
      await afterGracePeriod();
      expect(lobby.events.some(isPresence(alice.id, false))).toBe(false);

      await tab2.close();
      await lobby.waitFor(isPresence(alice.id, false));
    });

    // Spec scenario 2.
    it("doesn't flicker a user offline when they refresh the page", async () => {
      const alice = await join(server.baseUrl, "Alice");
      const lobby = await connect();
      const beforeRefresh = await connect({ userId: alice.id });
      await lobby.waitFor(isPresence(alice.id, true));

      await beforeRefresh.close();
      await connect({ userId: alice.id }); // the reloaded page reconnects
      await afterGracePeriod();

      const aliceEvents = lobby.events.filter(
        (e) => e.type === "presence.changed" && e.userId === alice.id,
      );
      expect(aliceEvents).toEqual([{ type: "presence.changed", userId: alice.id, online: true }]);
    });

    // Spec scenario 3.
    it("detects a connection that died without closing, and announces the user offline", async () => {
      const alice = await join(server.baseUrl, "Alice");
      const lobby = await connect();
      // A client that never answers pings: the laptop lid closed mid-session.
      const silent = await connect({ userId: alice.id, autoPong: false });
      await lobby.waitFor(isPresence(alice.id, true));

      await lobby.waitFor(isPresence(alice.id, false));
      // The server cut it off; it didn't close on its own (1006 = closed abnormally).
      await expect(silent.closed).resolves.toMatchObject({ code: 1006 });
    });
  });

  describe("connection checks", () => {
    it("rejects an unknown user id with close code 4404", async () => {
      const client = await connect({ userId: 999 });

      await expect(client.closed).resolves.toMatchObject({ code: WS_CLOSE.unknownUser });
    });

    it("rejects a malformed user id with close code 4400", async () => {
      const client = await connectClient(`${server.wsUrl}?userId=abc`);
      clients.push(client);

      await expect(client.closed).resolves.toMatchObject({ code: WS_CLOSE.invalidUserId });
    });
  });
}
