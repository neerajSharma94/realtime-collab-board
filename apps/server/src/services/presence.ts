import type { Redis } from 'ioredis';
import { presenceKey } from '../sync/bus.js';

const STALE_MS = 60_000;
const HEARTBEAT_MS = 20_000;

/**
 * Cross-instance "who is online in which board" index in Redis, used for the
 * live online counts on board lists (live cursors themselves travel over the
 * Yjs awareness protocol). Each connection is a hash field holding
 * `{ userId, ts }`; fields are refreshed by a heartbeat and readers ignore
 * stale ones, so a crashed instance's entries age out on their own.
 */
export class PresenceTracker {
  private readonly local = new Map<string, { boardId: string; userId: string }>();
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly redis: Redis,
    private readonly instanceId: string,
  ) {
    this.timer = setInterval(() => void this.heartbeat(), HEARTBEAT_MS);
    this.timer.unref();
  }

  private field(connId: string) {
    return `${this.instanceId}:${connId}`;
  }

  join(boardId: string, connId: string, userId: string): void {
    this.local.set(connId, { boardId, userId });
    void this.redis
      .multi()
      .hset(presenceKey(boardId), this.field(connId), JSON.stringify({ userId, ts: Date.now() }))
      .pexpire(presenceKey(boardId), STALE_MS * 2)
      .exec()
      .catch(() => undefined);
  }

  leave(boardId: string, connId: string): void {
    this.local.delete(connId);
    void this.redis.hdel(presenceKey(boardId), this.field(connId)).catch(() => undefined);
  }

  private async heartbeat(): Promise<void> {
    if (this.local.size === 0) return;
    const multi = this.redis.multi();
    const now = Date.now();
    for (const [connId, { boardId, userId }] of this.local) {
      multi.hset(presenceKey(boardId), this.field(connId), JSON.stringify({ userId, ts: now }));
      multi.pexpire(presenceKey(boardId), STALE_MS * 2);
    }
    await multi.exec().catch(() => undefined);
  }

  /** Distinct online users per board. */
  async onlineCounts(boardIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (boardIds.length === 0) return out;
    const multi = this.redis.multi();
    for (const id of boardIds) multi.hgetall(presenceKey(id));
    const results = (await multi.exec().catch(() => null)) ?? [];
    const cutoff = Date.now() - STALE_MS;
    boardIds.forEach((id, i) => {
      const hash = (results[i]?.[1] ?? {}) as Record<string, string>;
      const users = new Set<string>();
      for (const v of Object.values(hash)) {
        try {
          const { userId, ts } = JSON.parse(v) as { userId: string; ts: number };
          if (ts >= cutoff) users.add(userId);
        } catch {
          /* ignore malformed */
        }
      }
      out.set(id, users.size);
    });
    return out;
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    const multi = this.redis.multi();
    for (const [connId, { boardId }] of this.local) multi.hdel(presenceKey(boardId), this.field(connId));
    this.local.clear();
    await multi.exec().catch(() => undefined);
  }
}
