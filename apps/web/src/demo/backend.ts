/**
 * Domain logic of the demo backend, mirroring apps/server: access checks,
 * notifications, the activity recorder and version snapshots. Data lives in
 * db.ts (REST rows) and replicas.ts (board documents).
 */
import {
  type Activity,
  type ActivityEvent,
  type ActivitySink,
  type Board,
  type Comment,
  type Member,
  type Notification,
  type Role,
  SERVER_ORIGIN,
  type User,
  type Version,
  boardStats,
  colorForUser,
  getCard,
  parseMentions,
  setCommentCount,
} from '@corkloom/shared';
import * as Y from 'yjs';
import {
  type DbActivity,
  type DbBoard,
  type DbComment,
  type DbNotification,
  type DbUser,
  type DbVersion,
  type DemoDb,
  deleteVersionState,
  mutate,
  readDb,
  saveVersionState,
  uuid,
} from './db';
import { currentUserId, emit } from './events';
import { onReplicaChange, withReplica } from './replicas';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = (message = 'You don’t have permission to do that') => new HttpError(403, 'forbidden', message);

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

// -------------------------------------------------------------------- users

export const toUser = (u: DbUser): User => ({ id: u.id, name: u.name, email: u.email, handle: u.handle, color: colorForUser(u.id) });

export function actor(db: DemoDb, id: string | null) {
  const u = id ? db.users.find((x) => x.id === id) : undefined;
  return { id: id ?? '', name: u?.name ?? 'Someone', color: colorForUser(id ?? '') };
}

export function sessionUser(db: DemoDb = readDb()): DbUser | null {
  const id = currentUserId();
  return (id && db.users.find((u) => u.id === id)) || null;
}

export function requireUser(db: DemoDb): DbUser {
  const user = sessionUser(db);
  if (!user) throw new HttpError(401, 'unauthorized', 'Sign in to continue');
  return user;
}

// ------------------------------------------------------------------- access

export function workspaceRole(db: DemoDb, workspaceId: string, userId: string): Role | null {
  return db.members.find((m) => m.workspaceId === workspaceId && m.userId === userId)?.role ?? null;
}

export function requireWorkspaceRole(db: DemoDb, workspaceId: string, userId: string, required: Role): Role {
  const role = workspaceRole(db, workspaceId, userId);
  if (!role) throw notFound('Workspace');
  if (RANK[role] < RANK[required]) throw forbidden();
  return role;
}

export function requireBoardRole(db: DemoDb, boardId: string, userId: string, required: Role): { board: DbBoard; role: Role } {
  const board = db.boards.find((b) => b.id === boardId);
  const role = board ? workspaceRole(db, board.workspaceId, userId) : null;
  if (!board || !role) throw notFound('Board');
  if (RANK[role] < RANK[required]) {
    throw forbidden(required === 'editor' ? 'Viewers have read-only access to this board' : 'Only workspace owners can do that');
  }
  return { board, role };
}

/** Role of the signed-in user on a board (null if none). */
export function myBoardRole(boardId: string): Role | null {
  const db = readDb();
  const board = db.boards.find((b) => b.id === boardId);
  const me = currentUserId();
  return board && me ? workspaceRole(db, board.workspaceId, me) : null;
}

export function toBoard(db: DemoDb, b: DbBoard, role: Role): Board {
  return {
    id: b.id,
    workspaceId: b.workspaceId,
    workspaceName: db.workspaces.find((w) => w.id === b.workspaceId)?.name ?? '',
    name: b.name,
    description: b.description,
    template: b.template,
    role,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    onlineCount: 0,
  };
}

export function listMembers(db: DemoDb, workspaceId: string): Member[] {
  return db.members
    .filter((m) => m.workspaceId === workspaceId)
    .map((m) => ({ m, u: db.users.find((u) => u.id === m.userId)! }))
    .filter(({ u }) => u)
    .sort((a, b) => RANK[b.m.role] - RANK[a.m.role] || a.u.name.localeCompare(b.u.name))
    .map(({ m, u }) => ({ userId: u.id, name: u.name, email: u.email, handle: u.handle, role: m.role, color: colorForUser(u.id) }));
}

// ------------------------------------------------------------ notifications

export function toNotification(db: DemoDb, n: DbNotification): Notification {
  return {
    id: n.id,
    type: n.type,
    boardId: n.boardId,
    boardName: n.boardId ? (db.boards.find((b) => b.id === n.boardId)?.name ?? null) : null,
    cardId: n.cardId,
    actor: actor(db, n.actorId),
    preview: n.preview,
    read: n.readAt !== null,
    createdAt: n.createdAt,
  };
}

/** Store notifications and push them to the recipients' open tabs (the SSE stream). */
export function notify(input: { userIds: string[]; type: DbNotification['type']; actorId: string; boardId?: string | null; cardId?: string | null; preview: string }): void {
  const recipients = [...new Set(input.userIds)].filter((id) => id !== input.actorId);
  for (const userId of recipients) {
    const { db, row } = mutate((db) => {
      const row: DbNotification = {
        id: uuid(),
        userId,
        type: input.type,
        boardId: input.boardId ?? null,
        cardId: input.cardId ?? null,
        actorId: input.actorId,
        preview: input.preview.slice(0, 200),
        readAt: null,
        createdAt: new Date().toISOString(),
      };
      db.notifications.push(row);
      // Keep storage bounded.
      const mine = db.notifications.filter((n) => n.userId === userId);
      if (mine.length > 60) db.notifications = db.notifications.filter((n) => n.userId !== userId || mine.slice(-60).includes(n));
      return { db, row };
    });
    emit({ type: 'notification', userId, notification: toNotification(db, row) });
  }
}

// ----------------------------------------------------------------- activity

export function toActivity(db: DemoDb, a: DbActivity): Activity {
  return { id: String(a.id), boardId: a.boardId, actor: actor(db, a.actorId), type: a.type, payload: a.payload, createdAt: a.createdAt };
}

function writeActivity(e: ActivityEvent): void {
  if (e.type === 'card.moved' && e.payload.fromId === e.payload.toId) return;
  if (e.type === 'card.renamed' && e.payload.oldTitle === e.payload.title) return;
  mutate((db) => {
    db.activity.push({ id: db.nextActivityId++, boardId: e.boardId, actorId: e.actorId, type: e.type, payload: e.payload, createdAt: new Date().toISOString() });
    // Keep the newest 200 entries per board.
    const forBoard = db.activity.filter((a) => a.boardId === e.boardId);
    if (forBoard.length > 200) {
      const cutoff = forBoard[forBoard.length - 200]!.id;
      db.activity = db.activity.filter((a) => a.boardId !== e.boardId || a.id >= cutoff);
    }
  });
}

/**
 * Same coalescing as the server's ActivityRecorder: rapid events for one
 * subject (typing a title, dragging across columns) become one entry.
 */
class DemoActivitySink implements ActivitySink {
  private readonly buffered = new Map<string, { event: ActivityEvent; timer: ReturnType<typeof setTimeout> }>();

  record(event: ActivityEvent, coalesceKey?: string): void {
    if (!coalesceKey) return writeActivity(event);
    const key = `${event.boardId}:${event.actorId}:${coalesceKey}`;
    const prev = this.buffered.get(key);
    if (prev) {
      clearTimeout(prev.timer);
      if (event.type === 'card.moved' && prev.event.type === 'card.moved') {
        event = { ...event, payload: { ...event.payload, from: prev.event.payload.from, fromId: prev.event.payload.fromId } };
      }
      if (event.type === 'card.renamed' && prev.event.type === 'card.renamed') {
        event = { ...event, payload: { ...event.payload, oldTitle: prev.event.payload.oldTitle } };
      }
      if (prev.event.type === 'card.created' && event.type !== 'card.deleted') {
        event = { ...prev.event, payload: { ...prev.event.payload, title: event.payload.title ?? prev.event.payload.title } };
      }
    }
    const timer = setTimeout(() => {
      this.buffered.delete(key);
      writeActivity(event);
    }, 1500);
    this.buffered.set(key, { event, timer });
  }

  flush(): void {
    for (const { event, timer } of this.buffered.values()) {
      clearTimeout(timer);
      writeActivity(event);
    }
    this.buffered.clear();
  }
}

export const activitySink = new DemoActivitySink();
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => activitySink.flush());

export function recordActivity(e: ActivityEvent): void {
  writeActivity(e);
}

// ----------------------------------------------------------------- versions

const MAX_AUTO_VERSIONS = 15;
const AUTO_VERSION_MS = 3 * 60_000;

export function toVersion(db: DemoDb, v: DbVersion): Version {
  return {
    id: v.id,
    boardId: v.boardId,
    name: v.name,
    kind: v.kind,
    stats: v.stats,
    sizeBytes: v.sizeBytes,
    createdAt: v.createdAt,
    createdBy: v.createdBy ? actor(db, v.createdBy) : null,
  };
}

export function createVersion(boardId: string, doc: Y.Doc, opts: { name: string; kind: Version['kind']; userId: string | null; createdAt?: string }): string {
  const state = Y.encodeStateAsUpdate(doc);
  const s = boardStats(doc);
  const id = uuid();
  saveVersionState(id, state);
  mutate((db) => {
    db.versions.push({
      id,
      boardId,
      name: opts.name,
      kind: opts.kind,
      stats: { cards: s.cards, columns: s.columns, shapes: s.shapes },
      sizeBytes: state.byteLength,
      createdBy: opts.userId,
      createdAt: opts.createdAt ?? new Date().toISOString(),
    });
    if (opts.kind === 'auto') {
      const autos = db.versions.filter((v) => v.boardId === boardId && v.kind === 'auto');
      for (const old of autos.slice(0, Math.max(0, autos.length - MAX_AUTO_VERSIONS))) {
        deleteVersionState(old.id);
        db.versions = db.versions.filter((v) => v.id !== old.id);
      }
    }
  });
  return id;
}

// Autosave snapshots while people edit (the server takes one at most every 10 minutes; the demo every 3).
const autoTimers = new Map<string, ReturnType<typeof setTimeout>>();
onReplicaChange((boardId, doc) => {
  if (autoTimers.has(boardId)) return;
  autoTimers.set(
    boardId,
    setTimeout(() => {
      autoTimers.delete(boardId);
      const db = readDb();
      const latest = db.versions.filter((v) => v.boardId === boardId).reduce((max, v) => Math.max(max, Date.parse(v.createdAt)), 0);
      if (Date.now() - latest < AUTO_VERSION_MS || !db.boards.some((b) => b.id === boardId)) return;
      const name = `Autosave ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
      createVersion(boardId, doc, { name, kind: 'auto', userId: null });
    }, 5_000),
  );
});

// ----------------------------------------------------------------- comments

export function toComment(db: DemoDb, c: DbComment): Comment {
  return { id: c.id, boardId: c.boardId, cardId: c.cardId, author: actor(db, c.authorId), body: c.body, mentions: c.mentions, createdAt: c.createdAt };
}

async function syncCommentCount(boardId: string, cardId: string): Promise<void> {
  const count = readDb().comments.filter((c) => c.boardId === boardId && c.cardId === cardId).length;
  await withReplica(boardId, (doc) => setCommentCount(doc, cardId, count, SERVER_ORIGIN));
}

/** Same flow as POST /api/boards/:boardId/cards/:cardId/comments on the server. */
export async function createComment(boardId: string, cardId: string, authorId: string, body: string): Promise<Comment> {
  const { board } = requireBoardRole(readDb(), boardId, authorId, 'editor');
  const card = await withReplica(boardId, (doc) => getCard(doc, cardId));
  if (!card) throw new HttpError(404, 'not_found', 'Card not found');

  const handles = parseMentions(body);
  const db = readDb();
  const memberIds = new Set(db.members.filter((m) => m.workspaceId === board.workspaceId).map((m) => m.userId));
  const mentioned = db.users.filter((u) => memberIds.has(u.id) && handles.includes(u.handle));
  const row: DbComment = { id: uuid(), boardId, cardId, authorId, body, mentions: mentioned.map((m) => m.handle), createdAt: new Date().toISOString() };
  mutate((d) => d.comments.push(row));

  await syncCommentCount(boardId, cardId);
  const preview = `on “${card.title}”: ${body}`;
  const mentionedIds = mentioned.map((m) => m.id);
  notify({ userIds: mentionedIds, type: 'mention', actorId: authorId, boardId, cardId, preview });
  const assignees = card.assignees.filter((id) => !mentionedIds.includes(id) && memberIds.has(id));
  if (assignees.length) notify({ userIds: assignees, type: 'comment', actorId: authorId, boardId, cardId, preview });
  activitySink.record({ boardId, actorId: authorId, type: 'comment.created', payload: { cardId, title: card.title, preview: body.slice(0, 120) } });
  return toComment(readDb(), row);
}

export async function deleteComment(boardId: string, commentId: string, userId: string): Promise<void> {
  const { role } = requireBoardRole(readDb(), boardId, userId, 'viewer');
  const row = readDb().comments.find((c) => c.id === commentId && c.boardId === boardId);
  if (!row) throw notFound('Comment');
  if (row.authorId !== userId && role !== 'owner') throw forbidden('You can only delete your own comments');
  mutate((db) => {
    db.comments = db.comments.filter((c) => c.id !== commentId);
  });
  await syncCommentCount(boardId, row.cardId);
}
