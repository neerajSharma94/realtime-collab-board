/**
 * The fictional demo workspace ("Lumen Atlas"): people, boards, comments and
 * activity. Used by the server seed (Postgres) and by the static in-browser
 * demo, so both show exactly the same content.
 *
 * Exposed as `@corkloom/shared/demo` (not from the package index) so the web
 * app only loads it in the demo build, and only on first visit.
 */
import * as Y from 'yjs';
import { STICKY_COLORS } from '../colors.js';
import { addCard, getColumns, getLabels, setCommentCount, upsertLabel } from '../doc/kanban.js';
import { getCardsMap } from '../doc/schema.js';
import { type TemplateId, applyTemplate } from '../doc/templates.js';
import { addShape } from '../doc/whiteboard.js';
import type { ActivityType } from '../schemas.js';

export const DEMO_PASSWORD = 'corkloom-demo';
export const DEMO_USERS = [
  // Fixed ids keep demo data stable and give each person a distinct presence colour.
  { key: 'ava', id: '5ceeed9b-525b-4739-a88b-86ed81e765d2', name: 'Ava Lindqvist', email: 'ava@example.com', role: 'owner' },
  { key: 'leo', id: '0ff3a953-f186-4a3e-adee-279ed3ec2114', name: 'Leo Okafor', email: 'leo@example.com', role: 'editor' },
  { key: 'mia', id: '42118938-3918-4bc9-a61d-0fc7b4a8e173', name: 'Mia Tanaka', email: 'mia@example.com', role: 'editor' },
  { key: 'sam', id: '86c4d598-fe70-42c5-b056-7bb64c776ba4', name: 'Sam Rivera', email: 'sam@example.com', role: 'viewer' },
] as const;
export type DemoUserKey = (typeof DEMO_USERS)[number]['key'];
export type DemoUserIds = Record<DemoUserKey, string>;

export const DEMO_WORKSPACE_NAME = 'Lumen Atlas';
/** Leo also has a personal workspace. */
export const DEMO_SANDBOX_NAME = "Leo's sandbox";
export const DEMO_CHECKOUT_TITLE = 'Redesign booking checkout';

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function launchBoard(doc: Y.Doc, u: DemoUserIds): { checkout: string } {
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
    title: DEMO_CHECKOUT_TITLE,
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

function roadmapBoard(doc: Y.Doc, u: DemoUserIds): void {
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

function retroBoard(doc: Y.Doc, u: DemoUserIds): void {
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

export interface DemoBoardSpec {
  key: 'launch' | 'roadmap' | 'retro';
  name: string;
  description: string;
  template: TemplateId;
  /** How long ago the board was created. */
  ageHours: number;
}

export const DEMO_BOARDS: readonly DemoBoardSpec[] = [
  { key: 'launch', name: 'Launch v2.0', description: 'Sprint board for the v2.0 release of the trip planner.', template: 'sprint', ageHours: 18 },
  { key: 'roadmap', name: 'Q1 roadmap', description: 'Now / Next / Later for the first quarter.', template: 'roadmap', ageHours: 20 },
  { key: 'retro', name: 'Sprint 14 retro', description: 'What went well and what we will change.', template: 'retro', ageHours: 50 },
];

/** Comments on the checkout card: author, body, mentioned handles, minutes ago. */
export const DEMO_COMMENTS: readonly (readonly [DemoUserKey, string, readonly DemoUserKey[], number])[] = [
  ['mia', 'Hi-fi mocks are up on the whiteboard tab. @leo can you sanity-check the validation states?', ['leo'], 90],
  ['leo', 'Looks good. Inline validation needs the card BIN lookup, which adds ~80ms; fine behind a debounce.', [], 60],
  ['ava', '@mia @sam let’s demo this at Thursday’s review.', ['mia', 'sam'], 25],
];

/**
 * Build a demo board's document. Card creation times are spread over the
 * board's lifetime, and the checkout card's comment count matches
 * DEMO_COMMENTS.
 */
export function buildDemoBoard(spec: DemoBoardSpec, u: DemoUserIds): { doc: Y.Doc; checkoutCardId: string | null } {
  const doc = new Y.Doc();
  let checkoutCardId: string | null = null;
  if (spec.key === 'launch') checkoutCardId = launchBoard(doc, u).checkout;
  else if (spec.key === 'roadmap') roadmapBoard(doc, u);
  else retroBoard(doc, u);
  let i = 0;
  getCardsMap(doc).forEach((card) => {
    card.set('createdAt', new Date(Date.now() - Math.max(1, spec.ageHours - i++ * 2) * 3_600_000).toISOString());
  });
  if (checkoutCardId) setCommentCount(doc, checkoutCardId, DEMO_COMMENTS.length, null);
  return { doc, checkoutCardId };
}

export type DemoFeedEntry = [DemoUserKey, ActivityType, Record<string, unknown>, number];

/** Activity on the launch board (actor, type, payload, minutes ago), oldest first. */
export function demoFeed(checkoutCardId: string): DemoFeedEntry[] {
  const feed: DemoFeedEntry[] = [
    ...DEMO_COMMENTS.map(([by, body, , minsAgo]): DemoFeedEntry => [
      by,
      'comment.created',
      { cardId: checkoutCardId, title: DEMO_CHECKOUT_TITLE, preview: body.slice(0, 120) },
      minsAgo,
    ]),
    ['leo', 'card.moved', { title: 'Saved places: sync across devices', from: 'In progress', to: 'Review' }, 40],
    ['mia', 'card.created', { title: 'Audit colour contrast on map pins', column: 'Backlog' }, 33],
    ['leo', 'card.moved', { title: 'Rate-limit the search API', from: 'Review', to: 'Shipped' }, 12],
  ];
  // Oldest first so id order (used for paging) matches time order.
  return feed.sort((a, b) => b[3] - a[3]);
}
