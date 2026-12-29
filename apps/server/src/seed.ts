import {
  STICKY_COLORS,
  type TemplateId,
  addCard,
  addShape,
  applyTemplate,
  getCardsMap,
  getColumns,
  getLabels,
  setCommentCount,
  upsertLabel,
} from '@corkloom/shared';
import type { FastifyBaseLogger } from 'fastify';
import * as Y from 'yjs';
import { hashPassword } from './auth/password.js';
import { type Pool, withTx } from './db/pool.js';
import { createVersion } from './services/versions.js';
import type { Persistence } from './sync/persistence.js';

/** Fictional demo company and people. */
export const DEMO_PASSWORD = 'corkloom-demo';
export const DEMO_USERS = [
  // Fixed ids keep demo data stable and give each person a distinct presence colour.
  { key: 'ava', id: '5ceeed9b-525b-4739-a88b-86ed81e765d2', name: 'Ava Lindqvist', email: 'ava@example.com', role: 'owner' },
  { key: 'leo', id: '0ff3a953-f186-4a3e-adee-279ed3ec2114', name: 'Leo Okafor', email: 'leo@example.com', role: 'editor' },
  { key: 'mia', id: '42118938-3918-4bc9-a61d-0fc7b4a8e173', name: 'Mia Tanaka', email: 'mia@example.com', role: 'editor' },
  { key: 'sam', id: '86c4d598-fe70-42c5-b056-7bb64c776ba4', name: 'Sam Rivera', email: 'sam@example.com', role: 'viewer' },
] as const;
type Key = (typeof DEMO_USERS)[number]['key'];

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function launchBoard(doc: Y.Doc, u: Record<Key, string>) {
  applyTemplate(doc, 'sprint', { createdBy: u.ava });
  const [backlog, ready, progress, review, shipped] = getColumns(doc).map((c) => c.id) as [string, string, string, string, string];
  // Replace the template's starter cards with a realistic sprint.
  doc.getMap('cards').clear();
  const labels = Object.fromEntries(getLabels(doc).map((l) => [l.name, l.id])) as Record<string, string>;
  const design = upsertLabel(doc, { name: 'Design', color: '#7B5CD6' });
  const perf = upsertLabel(doc, { name: 'Performance', color: '#E0A100' });

  addCard(doc, {
    columnId: backlog,
    title: 'Offline itinerary export (PDF)',
    description: 'Travellers want a printable itinerary.\n\n- One page per day\n- Include confirmation codes\n- Respect the user’s locale for dates',
    labels: [labels.Feature!],
    createdBy: u.mia,
  });
  addCard(doc, { columnId: backlog, title: 'Audit colour contrast on map pins', labels: [design], assignees: [u.mia], createdBy: u.mia });
  addCard(doc, { columnId: backlog, title: 'Spike: vector tiles for the trip map', labels: [perf], createdBy: u.leo });
  addCard(doc, {
    columnId: ready,
    title: 'Shared trip budgets',
    description: '## Goal\nLet a group split costs per trip.\n\n**Out of scope:** currency conversion (next quarter).',
    labels: [labels.Feature!],
    assignees: [u.leo],
    dueDate: days(9),
    checklist: [{ text: 'Data model for expenses' }, { text: 'Split evenly / by share' }, { text: 'Settle-up summary' }],
    createdBy: u.ava,
  });
  addCard(doc, { columnId: ready, title: 'Fix timezone drift on flight cards', labels: [labels.Bug!], assignees: [u.leo], dueDate: days(3), createdBy: u.sam });
  const checkout = addCard(doc, {
    columnId: progress,
    title: 'Redesign booking checkout',
    description:
      '### Why\nDrop-off between *Review* and *Pay* is our biggest leak.\n\n### Plan\n1. Collapse to two steps\n2. Inline card validation\n3. Persist progress if the tab closes\n\nSee the flow on the **Whiteboard** tab.',
    labels: [labels.Feature!, design],
    assignees: [u.mia, u.ava],
    dueDate: days(5),
    checklist: [
      { text: 'Wireframes', done: true },
      { text: 'Usability test with 5 travellers', done: true },
      { text: 'Hi-fi mocks' },
      { text: 'Implementation' },
    ],
    createdBy: u.mia,
  });
  addCard(doc, {
    columnId: progress,
    title: 'Cut cold-start time of the trip view',
    labels: [perf],
    assignees: [u.leo],
    dueDate: days(2),
    checklist: [{ text: 'Profile on a mid-range phone', done: true }, { text: 'Lazy-load the map bundle' }],
    createdBy: u.leo,
  });
  addCard(doc, { columnId: review, title: 'Saved places: sync across devices', labels: [labels.Feature!], assignees: [u.leo], createdBy: u.leo });
  addCard(doc, { columnId: review, title: 'Update onboarding illustrations', labels: [design], assignees: [u.mia], dueDate: days(-1), createdBy: u.mia });
  addCard(doc, { columnId: shipped, title: 'Dark mode for the trip map', labels: [labels.Feature!, design], assignees: [u.mia], createdBy: u.mia });
  addCard(doc, { columnId: shipped, title: 'Rate-limit the search API', labels: [labels.Chore!], assignees: [u.leo], createdBy: u.leo });

  // Whiteboard: checkout flow diagram.
  addShape(doc, { type: 'text', x: 80, y: 20, w: 520, h: 44, text: 'Checkout flow v2', fontSize: 30, stroke: '#1E1B2E', createdBy: u.mia });
  const steps = ['Trip summary', 'Traveller details', 'Review & pay', 'Confirmation'];
  const fills = ['#B8E1FF', '#E5D4FF', '#FFC9A8', '#C3F0CA'];
  const ids = steps.map((text, i) =>
    addShape(doc, { type: 'rect', x: 80 + i * 260, y: 120, w: 190, h: 90, fill: fills[i]!, text, fontSize: 18, createdBy: u.mia }),
  );
  for (let i = 0; i < ids.length - 1; i++) {
    addShape(doc, { type: 'arrow', start: { shapeId: ids[i]!, x: 0, y: 0 }, end: { shapeId: ids[i + 1]!, x: 0, y: 0 }, strokeWidth: 2.5, createdBy: u.mia });
  }
  const decision = addShape(doc, { type: 'diamond', x: 600, y: 290, w: 170, h: 110, fill: '#FFE58F', text: 'Card valid?', createdBy: u.leo });
  addShape(doc, { type: 'arrow', start: { shapeId: ids[2]!, x: 0, y: 0 }, end: { shapeId: decision, x: 0, y: 0 }, createdBy: u.leo });
  const retry = addShape(doc, { type: 'ellipse', x: 300, y: 300, w: 170, h: 90, fill: '#FFD0E0', text: 'Inline error + retry', fontSize: 16, createdBy: u.leo });
  addShape(doc, { type: 'arrow', start: { shapeId: decision, x: 0, y: 0 }, end: { shapeId: retry, x: 0, y: 0 }, stroke: '#D6336C', createdBy: u.leo });
  const notes = [
    ['Apple Pay first on iOS?', u.ava],
    ['Keep promo code collapsed', u.mia],
    ['Show total incl. taxes early', u.leo],
    ['Save progress if tab closes', u.mia],
  ] as const;
  notes.forEach(([text, by], i) =>
    addShape(doc, {
      type: 'sticky',
      x: 880 + (i % 2) * 200,
      y: 280 + Math.floor(i / 2) * 170,
      w: 180,
      h: 150,
      fill: STICKY_COLORS[i % STICKY_COLORS.length]!,
      text,
      fontSize: 17,
      createdBy: by,
    }),
  );
  // A hand-drawn underline under the title.
  const points: number[] = [];
  for (let i = 0; i <= 40; i++) points.push(i * 9, Math.sin(i / 4) * 4);
  addShape(doc, { type: 'draw', x: 82, y: 70, points, stroke: '#E8622C', strokeWidth: 4, createdBy: u.mia });
  return { checkout };
}

function roadmapBoard(doc: Y.Doc, u: Record<Key, string>) {
  applyTemplate(doc, 'roadmap', { createdBy: u.ava });
  const [now, next, later, parked] = getColumns(doc).map((c) => c.id) as [string, string, string, string];
  const labels = Object.fromEntries(getLabels(doc).map((l) => [l.name, l.id])) as Record<string, string>;
  addCard(doc, { columnId: now, title: 'Group trips', labels: [labels.Growth!], assignees: [u.ava], dueDate: days(30), createdBy: u.ava });
  addCard(doc, { columnId: now, title: 'Payments platform migration', labels: [labels.Platform!], assignees: [u.leo], createdBy: u.ava });
  addCard(doc, { columnId: next, title: 'Partner hotel inventory', labels: [labels.Growth!], createdBy: u.ava });
  addCard(doc, { columnId: next, title: 'Accessibility review (WCAG 2.2)', labels: [labels.Platform!], assignees: [u.mia], createdBy: u.mia });
  addCard(doc, { columnId: later, title: 'Travel insurance add-on', createdBy: u.ava });
  addCard(doc, { columnId: parked, title: 'Loyalty points', description: 'Parked until partner contracts land.', createdBy: u.ava });
}

function retroBoard(doc: Y.Doc, u: Record<Key, string>) {
  applyTemplate(doc, 'retro', { createdBy: u.leo });
  const [well, improve, actions] = getColumns(doc).map((c) => c.id) as [string, string, string];
  addCard(doc, { columnId: well, title: 'Checkout usability tests ran on schedule', createdBy: u.mia });
  addCard(doc, { columnId: well, title: 'Zero sev-1 incidents', createdBy: u.leo });
  addCard(doc, { columnId: improve, title: 'PR reviews waited > 1 day', createdBy: u.leo });
  addCard(doc, { columnId: actions, title: 'Rotate a daily review buddy', assignees: [u.leo], dueDate: days(7), createdBy: u.ava });
  ['Pairing on the map bug was great', 'Too many meetings on Thursday', 'Ship smaller PRs'].forEach((text, i) =>
    addShape(doc, { type: 'sticky', x: 80 + i * 220, y: 280, w: 190, h: 150, fill: STICKY_COLORS[(i + 3) % STICKY_COLORS.length]!, text, createdBy: u.sam }),
  );
}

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
    const ws = await db.query<{ id: string }>("insert into workspaces (name, created_by) values ('Lumen Atlas', $1) returning id", [u.ava]);
    const workspaceId = ws.rows[0]!.id;
    for (const d of DEMO_USERS) {
      await db.query('insert into workspace_members (workspace_id, user_id, role) values ($1, $2, $3)', [workspaceId, u[d.key], d.role]);
    }
    // Leo also has a personal workspace.
    const personal = await db.query<{ id: string }>("insert into workspaces (name, created_by) values ('Leo''s sandbox', $1) returning id", [u.leo]);
    await db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [personal.rows[0]!.id, u.leo]);

    const boards: { name: string; description: string; template: TemplateId; build: (doc: Y.Doc) => unknown; ageHours: number }[] = [
      { name: 'Launch v2.0', description: 'Sprint board for the v2.0 release of the trip planner.', template: 'sprint', build: (d) => launchBoard(d, u), ageHours: 18 },
      { name: 'Q1 roadmap', description: 'Now / Next / Later for the first quarter.', template: 'roadmap', build: (d) => roadmapBoard(d, u), ageHours: 20 },
      { name: 'Sprint 14 retro', description: 'What went well and what we will change.', template: 'retro', build: (d) => retroBoard(d, u), ageHours: 50 },
    ];

    let launchId = '';
    let checkoutCardId = '';
    for (const b of boards) {
      const doc = new Y.Doc();
      const result = b.build(doc) as { checkout?: string } | undefined;
      // Spread card creation times over the board's lifetime.
      let i = 0;
      getCardsMap(doc).forEach((card) => {
        card.set('createdAt', new Date(Date.now() - Math.max(1, b.ageHours - i++ * 2) * 3_600_000).toISOString());
      });
      const { rows } = await db.query<{ id: string }>(
        `insert into boards (workspace_id, name, description, template, created_by, created_at, updated_at)
         values ($1, $2, $3, $4, $5, now() - make_interval(hours => $6), now() - make_interval(hours => $6)) returning id`,
        [workspaceId, b.name, b.description, b.template, u.ava, b.ageHours],
      );
      const boardId = rows[0]!.id;
      if (result?.checkout) {
        launchId = boardId;
        checkoutCardId = result.checkout;
        setCommentCount(doc, checkoutCardId, 3, null);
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
    const comments: [Key, string, string[], number][] = [
      ['mia', 'Hi-fi mocks are up on the whiteboard tab. @leo can you sanity-check the validation states?', ['leo'], 90],
      ['leo', 'Looks good. Inline validation needs the card BIN lookup, which adds ~80ms; fine behind a debounce.', [], 60],
      ['ava', '@mia @sam let’s demo this at Thursday’s review.', ['mia', 'sam'], 25],
    ];
    for (const [by, body, mentions, minsAgo] of comments) {
      await db.query(
        "insert into comments (board_id, card_id, author_id, body, mentions, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))",
        [launchId, checkoutCardId, u[by], body, mentions, minsAgo],
      );
      for (const m of mentions) {
        await db.query(
          "insert into notifications (user_id, type, board_id, card_id, actor_id, preview, created_at) values ($1, 'mention', $2, $3, $4, $5, now() - make_interval(mins => $6))",
          [u[m as Key], launchId, checkoutCardId, u[by], `on “Redesign booking checkout”: ${body}`, minsAgo],
        );
      }
    }
    const feed: [Key, string, Record<string, unknown>, number][] = [
      ...comments.map(([by, body, , minsAgo]): [Key, string, Record<string, unknown>, number] => [
        by,
        'comment.created',
        { cardId: checkoutCardId, title: 'Redesign booking checkout', preview: body.slice(0, 120) },
        minsAgo,
      ]),
      ['leo', 'card.moved', { title: 'Saved places: sync across devices', from: 'In progress', to: 'Review' }, 40],
      ['mia', 'card.created', { title: 'Audit colour contrast on map pins', column: 'Backlog' }, 33],
      ['leo', 'card.moved', { title: 'Rate-limit the search API', from: 'Review', to: 'Shipped' }, 12],
    ];
    // Insert oldest first so id order (used for paging) matches time order.
    feed.sort((a, b) => b[3] - a[3]);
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

