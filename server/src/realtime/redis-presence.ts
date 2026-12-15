import type { Redis } from "ioredis";
import type { EventBus } from "./event-bus.ts";
import type { Presence } from "./presence.ts";

/**
 * Redis version of presence: who is online across *all* server instances.
 *
 * Two Redis keys:
 * - `connections`: a sorted set of every open connection, on any instance.
 *   Member "userId:connectionId", score = when it expires (ms). Each instance
 *   renews its own connections' entries regularly. If an instance crashes, its
 *   entries simply stop being renewed and expire, so its users go offline
 *   without anyone having to say so.
 * - `online`: the set of user ids that have been announced online.
 *
 * A user is online while they have at least one unexpired connection.
 * Announcements happen exactly once, whichever instance notices first,
 * because the two Lua scripts below run atomically in Redis.
 *
 * Grace period: a closing connection isn't deleted. Its expiry is set to
 * "now + grace", and the user is checked once that has passed. A reconnect
 * within the grace period, on any instance, adds a new connection, so the user
 * never goes offline (spec scenario 2, across instances).
 *
 * This is still "derived from who is connected", as the spec asks, not a
 * stored is_online flag: every entry expires on its own unless a live
 * connection keeps renewing it.
 */
export type RedisPresenceOptions = {
  redis: Redis;
  events: EventBus;
  keyPrefix: string;
  offlineGraceMs: number;
  /** How often this instance renews its connections' entries. */
  refreshIntervalMs?: number;
  /** How long an entry lives without renewal (covers a few missed refreshes). */
  connectionTtlMs?: number;
  /** How often to look for expired connections (e.g. from a crashed instance). */
  sweepIntervalMs?: number;
};

/**
 * Adds a connection and marks its user online. Returns 1 if the user wasn't
 * online before: the caller announces it.
 */
const CONNECT_SCRIPT = `
-- KEYS[1] connections, KEYS[2] online; ARGV: member, expiresAt, userId
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
return redis.call('SADD', KEYS[2], ARGV[3])
`;

/**
 * Drops expired connections, then takes every online user with no
 * connection left out of the online set. Returns
 * { users who just went offline, users still online }.
 */
const SWEEP_SCRIPT = `
-- KEYS[1] connections, KEYS[2] online; ARGV[1] now (ms)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
local live = {}
for _, member in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  live[string.match(member, '^(%d+):')] = true
end
local wentOffline, stillOnline = {}, {}
for _, userId in ipairs(redis.call('SMEMBERS', KEYS[2])) do
  if live[userId] then
    table.insert(stillOnline, userId)
  else
    redis.call('SREM', KEYS[2], userId)
    table.insert(wentOffline, userId)
  end
end
return { wentOffline, stillOnline }
`;

export function createRedisPresence({
  redis,
  events,
  keyPrefix,
  offlineGraceMs,
  refreshIntervalMs = 30_000,
  connectionTtlMs = 90_000,
  sweepIntervalMs = 60_000,
}: RedisPresenceOptions): Presence {
  const connectionsKey = `${keyPrefix}presence:connections`;
  const onlineKey = `${keyPrefix}presence:online`;
  /** This instance's own open connections: connectionId -> userId. */
  const local = new Map<string, number>();
  const pendingChecks = new Set<NodeJS.Timeout>();
  let closed = false;

  const member = (userId: number, connectionId: string) => `${userId}:${connectionId}`;

  /** Logs background Redis failures, except during shutdown, when they're expected. */
  const logFailure = (what: string) => (error: unknown) => {
    if (!closed) console.error(`[presence] ${what} failed`, error);
  };

  /** Runs the sweep, announces anyone who went offline, and returns who is still online. */
  async function sweep(): Promise<number[]> {
    const [wentOffline, stillOnline] = (await redis.eval(
      SWEEP_SCRIPT,
      2,
      connectionsKey,
      onlineKey,
      Date.now(),
    )) as [string[], string[]];
    for (const userId of wentOffline) {
      await events.publish({ type: "presence.changed", userId: Number(userId), online: false });
    }
    return stillOnline.map(Number);
  }

  // Renew this instance's entries (one ZADD for all of them). XX = update
  // only, so a connection already closed and swept is never brought back.
  const refreshTimer = setInterval(() => {
    if (local.size === 0) return;
    const expiresAt = Date.now() + connectionTtlMs;
    const scoreMembers = [...local].flatMap(([connectionId, userId]) => [
      expiresAt,
      member(userId, connectionId),
    ]);
    redis.zadd(connectionsKey, "XX", ...scoreMembers).catch(logFailure("refresh"));
  }, refreshIntervalMs);

  // Clean up after crashed instances. This runs even if no one has *joined*
  // on this instance: its watch-only (lobby) sockets need to hear about it
  // too. It costs nothing while idle, because Vercel freezes an instance that
  // has no open connections.
  const sweepTimer = setInterval(() => {
    sweep().catch(logFailure("sweep"));
  }, sweepIntervalMs);

  refreshTimer.unref();
  sweepTimer.unref();

  return {
    async connect(userId, connectionId) {
      if (closed) return;
      local.set(connectionId, userId);
      const added = await redis.eval(
        CONNECT_SCRIPT,
        2,
        connectionsKey,
        onlineKey,
        member(userId, connectionId),
        Date.now() + connectionTtlMs,
        userId,
      );
      if (added === 1) await events.publish({ type: "presence.changed", userId, online: true });
    },

    async disconnect(userId, connectionId) {
      if (closed || !local.delete(connectionId)) return;
      // Keep counting this connection for the grace period, then check.
      await redis.zadd(connectionsKey, "XX", Date.now() + offlineGraceMs, member(userId, connectionId));
      const check = setTimeout(() => {
        pendingChecks.delete(check);
        sweep().catch(logFailure("offline check"));
      }, offlineGraceMs + 50);
      check.unref();
      pendingChecks.add(check);
    },

    // Sweep first, so a snapshot never includes connections that have expired
    // (e.g. after an instance crashed while nobody else was online).
    onlineUserIds: () => sweep(),

    async close() {
      closed = true;
      clearInterval(refreshTimer);
      clearInterval(sweepTimer);
      for (const check of pendingChecks) clearTimeout(check);
      pendingChecks.clear();
      // Release every connection on this instance in one command: each counts
      // for the grace period, so clients that reconnect to another instance in
      // time never show as offline. Other instances' sweeps announce the rest.
      if (local.size > 0) {
        const expiresAt = Date.now() + offlineGraceMs;
        const scoreMembers = [...local].flatMap(([connectionId, userId]) => [
          expiresAt,
          member(userId, connectionId),
        ]);
        local.clear();
        await redis.zadd(connectionsKey, "XX", ...scoreMembers).catch((error: unknown) => {
          console.error("[presence] release on shutdown failed", error);
        });
      }
    },
  };
}
