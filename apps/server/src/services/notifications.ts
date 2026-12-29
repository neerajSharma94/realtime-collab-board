import { type Notification, colorForUser } from '@corkloom/shared';
import type { Queryable } from '../db/pool.js';
import { type RedisBus, userChannel } from '../sync/bus.js';

interface NotificationRow {
  id: string;
  type: Notification['type'];
  board_id: string | null;
  board_name: string | null;
  card_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  preview: string;
  read_at: Date | null;
  created_at: Date;
}

export function toNotification(r: NotificationRow): Notification {
  return {
    id: r.id,
    type: r.type,
    boardId: r.board_id,
    boardName: r.board_name,
    cardId: r.card_id,
    actor: { id: r.actor_id ?? '', name: r.actor_name ?? 'Someone', color: colorForUser(r.actor_id ?? '') },
    preview: r.preview,
    read: r.read_at !== null,
    createdAt: r.created_at.toISOString(),
  };
}

const SELECT = `
  select n.id, n.type, n.board_id, b.name as board_name, n.card_id, n.actor_id, u.name as actor_name,
         n.preview, n.read_at, n.created_at
    from notifications n
    left join boards b on b.id = n.board_id
    left join users u on u.id = n.actor_id`;

/** Persists notifications and pushes them to the recipient's open tabs (any instance) via Redis. */
export class Notifier {
  constructor(
    private readonly db: Queryable,
    private readonly bus: RedisBus,
  ) {}

  async notify(input: {
    userIds: string[];
    type: Notification['type'];
    actorId: string;
    boardId?: string | null;
    cardId?: string | null;
    preview: string;
  }): Promise<void> {
    const recipients = [...new Set(input.userIds)].filter((id) => id !== input.actorId);
    for (const userId of recipients) {
      const { rows } = await this.db.query<{ id: string }>(
        `insert into notifications (user_id, type, board_id, card_id, actor_id, preview)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [userId, input.type, input.boardId ?? null, input.cardId ?? null, input.actorId, input.preview.slice(0, 200)],
      );
      const full = await this.db.query<NotificationRow>(`${SELECT} where n.id = $1`, [rows[0]!.id]);
      if (full.rows[0]) {
        await this.bus.publishJson(userChannel(userId), { type: 'notification', notification: toNotification(full.rows[0]) });
      }
    }
  }

  async list(userId: string): Promise<{ items: Notification[]; unread: number }> {
    const { rows } = await this.db.query<NotificationRow>(`${SELECT} where n.user_id = $1 order by n.created_at desc limit 30`, [userId]);
    const unread = await this.db.query<{ count: string }>('select count(*) from notifications where user_id = $1 and read_at is null', [userId]);
    return { items: rows.map(toNotification), unread: Number(unread.rows[0]?.count ?? 0) };
  }
}
