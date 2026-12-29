/**
 * First-visit seeding of the demo backend from the same fictional workspace
 * the server seeds into Postgres (`@corkloom/shared/demo`). Loaded lazily: a
 * returning visitor never downloads this chunk.
 */
import {
  DEMO_BOARDS,
  DEMO_CHECKOUT_TITLE,
  DEMO_COMMENTS,
  DEMO_PASSWORD,
  DEMO_SANDBOX_NAME,
  DEMO_USERS,
  DEMO_WORKSPACE_NAME,
  type DemoUserIds,
  buildDemoBoard,
  demoFeed,
} from '@corkloom/shared/demo';
import * as Y from 'yjs';
import { createVersion } from './backend';
import { type DbBoard, type DemoDb, hashPassword, saveSeed, uuid, writeDb } from './db';
import { DEMO_IDS } from './ids';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const HOUR = 3_600_000;
const MINUTE = 60_000;

export async function seedDemo(): Promise<void> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const u = Object.fromEntries(DEMO_USERS.map((d) => [d.key, d.id])) as DemoUserIds;
  const db: DemoDb = {
    schema: 1,
    users: DEMO_USERS.map((d) => ({ id: d.id, name: d.name, email: d.email, handle: d.key, passwordHash })),
    workspaces: [
      { id: DEMO_IDS.workspace, name: DEMO_WORKSPACE_NAME, createdBy: u.ava, createdAt: ago(60 * HOUR) },
      { id: DEMO_IDS.sandbox, name: DEMO_SANDBOX_NAME, createdBy: u.leo, createdAt: ago(59 * HOUR) },
    ],
    members: [
      ...DEMO_USERS.map((d) => ({ workspaceId: DEMO_IDS.workspace, userId: d.id, role: d.role })),
      { workspaceId: DEMO_IDS.sandbox, userId: u.leo, role: 'owner' as const },
    ],
    boards: [],
    comments: [],
    notifications: [],
    activity: [],
    versions: [],
    nextActivityId: 1,
    flags: {},
  };

  let launchId = '';
  let checkoutCardId = '';
  const boards: { board: DbBoard; doc: Y.Doc }[] = [];
  for (const spec of DEMO_BOARDS) {
    const { doc, checkoutCardId: checkout } = buildDemoBoard(spec, u);
    const id = DEMO_IDS.boards[spec.key];
    const at = ago(spec.ageHours * HOUR);
    const board: DbBoard = { id, workspaceId: DEMO_IDS.workspace, name: spec.name, description: spec.description, template: spec.template, createdBy: u.ava, createdAt: at, updatedAt: at };
    db.boards.push(board);
    db.activity.push({ id: 0, boardId: id, actorId: u.ava, type: 'board.created', payload: { name: spec.name, template: spec.template }, createdAt: at });
    saveSeed(id, Y.encodeStateAsUpdate(doc));
    boards.push({ board, doc });
    if (checkout) {
      launchId = id;
      checkoutCardId = checkout;
    }
  }

  for (const [by, body, mentions, minsAgo] of DEMO_COMMENTS) {
    const createdAt = ago(minsAgo * MINUTE);
    db.comments.push({ id: uuid(), boardId: launchId, cardId: checkoutCardId, authorId: u[by], body, mentions: [...mentions], createdAt });
    for (const m of mentions) {
      db.notifications.push({
        id: uuid(),
        userId: u[m],
        type: 'mention',
        boardId: launchId,
        cardId: checkoutCardId,
        actorId: u[by],
        preview: `on “${DEMO_CHECKOUT_TITLE}”: ${body}`,
        readAt: null,
        createdAt,
      });
    }
  }
  for (const [by, type, payload, minsAgo] of demoFeed(checkoutCardId)) {
    db.activity.push({ id: 0, boardId: launchId, actorId: u[by], type, payload, createdAt: ago(minsAgo * MINUTE) });
  }
  // Ids in time order (the feed pages by id, newest first).
  db.activity.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  db.activity.forEach((a, i) => (a.id = i + 1));
  db.nextActivityId = db.activity.length + 1;

  writeDb(db);
  for (const { board, doc } of boards) {
    createVersion(board.id, doc, { name: 'Initial plan', kind: 'manual', userId: u.ava, createdAt: board.createdAt });
    doc.destroy();
  }
}
