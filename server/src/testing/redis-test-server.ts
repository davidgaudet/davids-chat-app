import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { createRedisBackend, type RealtimeBackend } from "../realtime/backend.ts";
import { TEST_REDIS_PRESENCE_TIMING, TEST_TIMING } from "./test-server.ts";

/**
 * Starts a throwaway `redis-server` for tests: a free port, nothing saved to
 * disk, stopped afterwards. Tests that need it use
 * `describe.skipIf(!redisAvailable)`, so `pnpm test` still passes, with those
 * tests skipped, on a machine without Redis.
 */
export const redisAvailable = spawnSync("redis-server", ["--version"]).status === 0;

export type TestRedis = { url: string; stop(): Promise<void> };

export async function startTestRedis(): Promise<TestRedis> {
  const port = await freePort();
  const child = spawn("redis-server", ["--port", String(port), "--save", "", "--appendonly", "no"], {
    stdio: "ignore",
  });
  await waitForPort(port);
  return {
    url: `redis://127.0.0.1:${port}`,
    async stop() {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await exited;
    },
  };
}

/**
 * A Redis backend for one server instance. Instances that should see each
 * other pass the same `keyPrefix`; a fresh prefix keeps tests independent.
 */
export function testRedisBackend(url: string, keyPrefix = `test:${randomUUID()}:`): RealtimeBackend {
  return createRedisBackend({
    url,
    keyPrefix,
    offlineGraceMs: TEST_TIMING.offlineGraceMs,
    presenceTiming: TEST_REDIS_PRESENCE_TIMING,
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

async function waitForPort(port: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const open = await new Promise<boolean>((resolve) => {
      const socket = net.connect(port, "127.0.0.1", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (open) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`redis-server didn't start on port ${port}`);
}
