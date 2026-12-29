import {
  DEMO_BOARDS,
  DEMO_CHECKOUT_TITLE,
  DEMO_COMMENTS,
  DEMO_PASSWORD,
  DEMO_SANDBOX_NAME,
  DEMO_USERS,
  DEMO_WORKSPACE_NAME,
  type DemoUserKey,
  buildDemoBoard,
  demoFeed,
} from '@corkloom/shared/demo';
import type { FastifyBaseLogger } from 'fastify';
import * as Y from 'yjs';
import { hashPassword } from './auth/password.js';
import { type Pool, withTx } from './db/pool.js';
import { createVersion } from './services/versions.js';
import type { Persistence } from './sync/persistence.js';

/** Fictional demo company and people (shared with the static in-browser demo). */
export { DEMO_PASSWORD, DEMO_USERS };
type Key = DemoUserKey;

/**
 * Create the demo workspace if it doesn't exist. Idempotent and safe to run
 * from several instances at once (guarded by an advisory lock).
 */
export async function seedDemo(pool: Pool, persistence: Persistence, log?: Pick<FastifyBaseLogger, 'info'>): Promise<boolean> {
  return withTx(pool, async (db) => {
    await db.query('select pg_advisory_xact_lock(hashtext($1))', ['corkloom:seed']);
    const exists = await db.query('select 1 from users where email = $1', [DEMO_USERS[0].email]);
    if (exists.rowCount) return false;

    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const u = {} as Record<Key, string>;
    for (const d of DEMO_USERS) {
      const { rows } = await db.query<{ id: string }>(
        'insert into users (id, email, name, handle, password_hash) values ($1, $2, $3, $4, $5) returning id',
        [d.id, d.email, d.name, d.key, passwordHash],
      );
      u[d.key] = rows[0]!.id;
    }
    const ws = await db.query<{ id: string }>('insert into workspaces (name, created_by) values ($1, $2) returning id', [DEMO_WORKSPACE_NAME, u.ava]);
    const workspaceId = ws.rows[0]!.id;
    for (const d of DEMO_USERS) {
      await db.query('insert into workspace_members (workspace_id, user_id, role) values ($1, $2, $3)', [workspaceId, u[d.key], d.role]);
    }
    // Leo also has a personal workspace.
    const personal = await db.query<{ id: string }>('insert into workspaces (name, created_by) values ($1, $2) returning id', [DEMO_SANDBOX_NAME, u.leo]);
    await db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [personal.rows[0]!.id, u.leo]);

    let launchId = '';
    let checkoutCardId = '';
    for (const b of DEMO_BOARDS) {
      const { doc, checkoutCardId: checkout } = buildDemoBoard(b, u);
      const { rows } = await db.query<{ id: string }>(
        `insert into boards (workspace_id, name, description, template, created_by, created_at, updated_at)
         values ($1, $2, $3, $4, $5, now() - make_interval(hours => $6), now() - make_interval(hours => $6)) returning id`,
        [workspaceId, b.name, b.description, b.template, u.ava, b.ageHours],
      );
      const boardId = rows[0]!.id;
      if (checkout) {
        launchId = boardId;
        checkoutCardId = checkout;
      }
      await persistence.storeInitial(boardId, Y.encodeStateAsUpdate(doc), db);
      await createVersion(db, boardId, doc, { name: 'Initial plan', kind: 'manual', userId: u.ava });
      await db.query(
        "insert into activity (board_id, actor_id, type, payload, created_at) values ($1, $2, 'board.created', $3, now() - make_interval(hours => $4))",
        [boardId, u.ava, JSON.stringify({ name: b.name, template: b.template }), b.ageHours],
      );
      doc.destroy();
    }

    // Comments, mentions and notifications on the checkout card.
    for (const [by, body, mentions, minsAgo] of DEMO_COMMENTS) {
      await db.query(
        "insert into comments (board_id, card_id, author_id, body, mentions, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))",
        [launchId, checkoutCardId, u[by], body, [...mentions], minsAgo],
      );
      for (const m of mentions) {
        await db.query(
          "insert into notifications (user_id, type, board_id, card_id, actor_id, preview, created_at) values ($1, 'mention', $2, $3, $4, $5, now() - make_interval(mins => $6))",
          [u[m], launchId, checkoutCardId, u[by], `on “${DEMO_CHECKOUT_TITLE}”: ${body}`, minsAgo],
        );
      }
    }
    // Oldest first so id order (used for paging) matches time order.
    const feed = demoFeed(checkoutCardId);
    for (const [by, type, payload, minsAgo] of feed) {
      await db.query('insert into activity (board_id, actor_id, type, payload, created_at) values ($1, $2, $3, $4, now() - make_interval(mins => $5))', [
        launchId,
        u[by],
        type,
        JSON.stringify(payload),
        minsAgo,
      ]);
    }
    log?.info({ workspaceId }, 'seeded demo workspace');
    return true;
  });
}

