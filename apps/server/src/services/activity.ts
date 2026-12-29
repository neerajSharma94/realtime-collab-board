import type { ActivityType } from '@corkloom/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Queryable } from '../db/pool.js';

export interface ActivityEvent {
  boardId: string;
  actorId: string | null;
  type: ActivityType;
  payload: Record<string, unknown>;
}

interface Buffered {
  event: ActivityEvent;
  timer: NodeJS.Timeout;
}

/**
 * Writes activity rows. Rapid-fire events for the same subject (typing a
 * card title, dragging a card across several columns) are coalesced: only
 * the final state is recorded once the subject has been quiet for `windowMs`.
 */
export class ActivityRecorder {
  private readonly buffered = new Map<string, Buffered>();

  constructor(
    private readonly db: Queryable,
    private readonly log: FastifyBaseLogger,
    private readonly windowMs = 1500,
  ) {}

  record(event: ActivityEvent, coalesceKey?: string): void {
    if (!coalesceKey) {
      void this.write(event);
      return;
    }
    const key = `${event.boardId}:${event.actorId}:${coalesceKey}`;
    const prev = this.buffered.get(key);
    if (prev) {
      clearTimeout(prev.timer);
      // Keep the original "from" so A->B->C reads as A->C.
      if (event.type === 'card.moved' && prev.event.type === 'card.moved') {
        event = { ...event, payload: { ...event.payload, from: prev.event.payload.from, fromId: prev.event.payload.fromId } };
      }
      if (event.type === 'card.renamed' && prev.event.type === 'card.renamed') {
        event = { ...event, payload: { ...event.payload, oldTitle: prev.event.payload.oldTitle } };
      }
      if (prev.event.type === 'card.created' && event.type !== 'card.deleted') {
        // A rename right after creation is just part of creating it.
        event = { ...prev.event, payload: { ...prev.event.payload, title: event.payload.title ?? prev.event.payload.title } };
      }
    }
    const timer = setTimeout(() => {
      this.buffered.delete(key);
      void this.write(event);
    }, this.windowMs);
    this.buffered.set(key, { event, timer });
  }

  private async write(e: ActivityEvent): Promise<void> {
    if (e.type === 'card.moved' && e.payload.fromId === e.payload.toId) return;
    if (e.type === 'card.renamed' && e.payload.oldTitle === e.payload.title) return;
    try {
      await this.db.query('insert into activity (board_id, actor_id, type, payload) values ($1, $2, $3, $4)', [
        e.boardId,
        e.actorId,
        e.type,
        JSON.stringify(e.payload),
      ]);
    } catch (err) {
      this.log.warn({ err }, 'failed to record activity');
    }
  }

  async flushAll(): Promise<void> {
    const pending = [...this.buffered.values()];
    this.buffered.clear();
    await Promise.all(
      pending.map((b) => {
        clearTimeout(b.timer);
        return this.write(b.event);
      }),
    );
  }
}
