import * as Y from 'yjs';
import type { FastifyBaseLogger } from 'fastify';
import { type Pool, withTx } from '../db/pool.js';

interface Pending {
  updates: Uint8Array[];
  timer: NodeJS.Timeout | null;
  flushing: Promise<void> | null;
}

/**
 * Yjs persistence on Postgres.
 *
 * - Every instance appends only the updates *its own clients* produced
 *   (updates relayed through Redis are persisted by their origin instance),
 *   so nothing is written twice.
 * - Updates are debounced and merged (`Y.mergeUpdates`) into one row per
 *   flush to keep write amplification low under bursts of keystrokes.
 * - When a board's log exceeds `compactThreshold` rows, the rows are folded
 *   into a single garbage-collected state update inside a transaction holding
 *   a per-board advisory lock. Yjs updates are commutative and idempotent, so
 *   rows appended concurrently by another instance (id > the compacted max)
 *   remain valid and nothing is lost.
 */
export class Persistence {
  private readonly pending = new Map<string, Pending>();
  private readonly rowCounts = new Map<string, number>();
  private readonly compacting = new Set<string>();

  constructor(
    private readonly pool: Pool,
    private readonly opts: { debounceMs: number; compactThreshold: number; log: FastifyBaseLogger },
  ) {}

  async load(boardId: string): Promise<Uint8Array[]> {
    const { rows } = await this.pool.query<{ data: Buffer }>('select data from board_updates where board_id = $1 order by id', [boardId]);
    this.rowCounts.set(boardId, rows.length);
    return rows.map((r) => new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
  }

  /** Store a full state (used when creating a board). */
  async storeInitial(boardId: string, state: Uint8Array, db: Pick<Pool, 'query'> = this.pool): Promise<void> {
    await db.query('insert into board_updates (board_id, data) values ($1, $2)', [boardId, Buffer.from(state)]);
  }

  enqueue(boardId: string, update: Uint8Array): void {
    let p = this.pending.get(boardId);
    if (!p) {
      p = { updates: [], timer: null, flushing: null };
      this.pending.set(boardId, p);
    }
    p.updates.push(update);
    if (!p.timer) {
      p.timer = setTimeout(() => void this.flush(boardId), this.opts.debounceMs);
    }
  }

  async flush(boardId: string): Promise<void> {
    const p = this.pending.get(boardId);
    if (!p) return;
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
    }
    if (p.flushing) await p.flushing;
    if (p.updates.length === 0) return;
    const batch = p.updates.splice(0);
    const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
    p.flushing = (async () => {
      try {
        await this.pool.query('insert into board_updates (board_id, data) values ($1, $2)', [boardId, Buffer.from(merged)]);
        await this.pool.query('update boards set updated_at = now() where id = $1', [boardId]);
        const count = (this.rowCounts.get(boardId) ?? 0) + 1;
        this.rowCounts.set(boardId, count);
        if (count >= this.opts.compactThreshold) void this.compact(boardId);
      } catch (err) {
        // Put the batch back so the next flush retries it.
        p.updates.unshift(merged);
        this.opts.log.error({ err, boardId }, 'failed to persist update');
        if (!p.timer) p.timer = setTimeout(() => void this.flush(boardId), 1000);
      }
    })();
    try {
      await p.flushing;
    } finally {
      p.flushing = null;
      if (p.updates.length === 0 && !p.timer) this.pending.delete(boardId);
    }
  }

  async flushAll(): Promise<void> {
    await Promise.all([...this.pending.keys()].map((id) => this.flush(id)));
  }

  /** Fold the update log into one row. Returns rows before/after and byte sizes. */
  async compact(boardId: string): Promise<{ before: number; after: number; bytesBefore: number; bytesAfter: number } | null> {
    if (this.compacting.has(boardId)) return null;
    this.compacting.add(boardId);
    try {
      return await withTx(this.pool, async (client) => {
        // hashtext() maps the board id to the advisory lock keyspace.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [`compact:${boardId}`]);
        const { rows } = await client.query<{ id: string; data: Buffer }>(
          'select id, data from board_updates where board_id = $1 order by id',
          [boardId],
        );
        if (rows.length <= 1) {
          this.rowCounts.set(boardId, rows.length);
          return null;
        }
        const doc = new Y.Doc({ gc: true });
        let bytesBefore = 0;
        for (const r of rows) {
          bytesBefore += r.data.byteLength;
          Y.applyUpdate(doc, r.data);
        }
        const state = Y.encodeStateAsUpdate(doc);
        doc.destroy();
        const maxId = rows[rows.length - 1]!.id;
        await client.query('delete from board_updates where board_id = $1 and id <= $2', [boardId, maxId]);
        await client.query('insert into board_updates (board_id, data) values ($1, $2)', [boardId, Buffer.from(state)]);
        this.rowCounts.set(boardId, 1);
        const result = { before: rows.length, after: 1, bytesBefore, bytesAfter: state.byteLength };
        this.opts.log.info({ boardId, ...result }, 'compacted board update log');
        return result;
      });
    } finally {
      this.compacting.delete(boardId);
    }
  }

  forget(boardId: string): void {
    this.rowCounts.delete(boardId);
  }
}
