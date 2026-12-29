import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from '../db/pool.js';
import { type RoomDeps, Room } from './room.js';

/**
 * Owns the rooms loaded on this instance. Rooms are loaded on first use (a
 * socket connecting or a REST handler that needs the live document) and
 * unloaded `idleMs` after the last user leaves.
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly loading = new Map<string, Promise<Room>>();
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly pool: Pool,
    private readonly deps: RoomDeps,
    private readonly idleMs: number,
    private readonly log: FastifyBaseLogger,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  peek(boardId: string): Room | undefined {
    return this.rooms.get(boardId);
  }

  /** Get (loading if needed) the room for a board. Returns null if the board doesn't exist. */
  async get(boardId: string): Promise<Room | null> {
    this.cancelIdle(boardId);
    const existing = this.rooms.get(boardId);
    if (existing) return existing;
    let pending = this.loading.get(boardId);
    if (!pending) {
      pending = (async () => {
        const { rows } = await this.pool.query<{ workspace_id: string }>('select workspace_id from boards where id = $1', [boardId]);
        if (!rows[0]) throw new BoardNotFoundError();
        const room = new Room(boardId, rows[0].workspace_id, this.deps);
        await room.load();
        this.rooms.set(boardId, room);
        return room;
      })();
      this.loading.set(boardId, pending);
      pending.finally(() => this.loading.delete(boardId)).catch(() => undefined);
    }
    try {
      return await pending;
    } catch (err) {
      if (err instanceof BoardNotFoundError) return null;
      throw err;
    }
  }

  /** Borrow a room for a server-side operation; always pair with `release`. */
  async acquire(boardId: string): Promise<Room | null> {
    const room = await this.get(boardId);
    if (room) room.holders++;
    return room;
  }

  release(room: Room): void {
    room.holders = Math.max(0, room.holders - 1);
    this.maybeUnload(room);
  }

  maybeUnload(room: Room): void {
    if (!room.isIdle || room.destroyed) return;
    this.cancelIdle(room.boardId);
    const timer = setTimeout(() => {
      this.idleTimers.delete(room.boardId);
      if (!room.isIdle || this.rooms.get(room.boardId) !== room) return;
      this.rooms.delete(room.boardId);
      room.destroy().catch((err: unknown) => this.log.error({ err }, 'room destroy failed'));
    }, this.idleMs);
    timer.unref();
    this.idleTimers.set(room.boardId, timer);
  }

  private cancelIdle(boardId: string) {
    const t = this.idleTimers.get(boardId);
    if (t) {
      clearTimeout(t);
      this.idleTimers.delete(boardId);
    }
  }

  /** Disconnect sockets so clients reconnect and are re-authorised (role change, removal, deletion). */
  disconnect(filter: { boardId?: string; workspaceId?: string; userId?: string }, code: number, reason: string): void {
    for (const room of this.rooms.values()) {
      if (filter.boardId && room.boardId !== filter.boardId) continue;
      if (filter.workspaceId && room.workspaceId !== filter.workspaceId) continue;
      room.closeAll(code, reason, (c) => !filter.userId || c.user.id === filter.userId);
    }
  }

  async closeAll(): Promise<void> {
    for (const t of this.idleTimers.values()) clearTimeout(t);
    this.idleTimers.clear();
    await Promise.allSettled([...this.loading.values()]);
    const rooms = [...this.rooms.values()];
    this.rooms.clear();
    await Promise.all(rooms.map((r) => r.destroy()));
  }
}

class BoardNotFoundError extends Error {}
