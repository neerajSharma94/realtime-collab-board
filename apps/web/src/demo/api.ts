/**
 * Fetch-level mock of the REST API. `installFetch()` wraps window.fetch so
 * any request to /api/* is answered in the browser with the same routes,
 * status codes and JSON shapes as apps/server; everything else passes through.
 */
import {
  SERVER_ORIGIN,
  type Workspace,
  addMemberInput,
  applyTemplate,
  canManage,
  createBoardInput,
  createCommentInput,
  createVersionInput,
  createWorkspaceInput,
  docFromUpdate,
  handleFromName,
  loginInput,
  registerInput,
  restoreDocContent,
  updateBoardInput,
  updateMemberInput,
} from '@corkloom/shared';
import * as Y from 'yjs';
import {
  HttpError,
  activitySink,
  createComment,
  createVersion,
  deleteComment,
  forbidden,
  listMembers,
  notFound,
  notify,
  requireBoardRole,
  requireUser,
  requireWorkspaceRole,
  toActivity,
  toBoard,
  toComment,
  toNotification,
  toUser,
  toVersion,
  workspaceRole,
} from './backend';
import { type DemoDb, deleteSeed, deleteVersionState, hashPassword, loadVersionState, mutate, readDb, saveSeed, uuid } from './db';
import { emit, signIn, signOut } from './events';
import { dropReplica, withReplica } from './replicas';

interface Ctx {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Result = Response | object;
type Handler = (ctx: Ctx) => Result | Promise<Result>;

const routes: { method: string; re: RegExp; keys: string[]; handler: Handler }[] = [];
function route(method: string, path: string, handler: Handler) {
  const keys: string[] = [];
  const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k: string) => (keys.push(k), '([^/]+)'))}$`);
  routes.push({ method, re, keys, handler });
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const created = (body: unknown) => json(201, body);

function assertHasOwner(db: DemoDb, workspaceId: string) {
  if (!db.members.some((m) => m.workspaceId === workspaceId && m.role === 'owner')) {
    throw new HttpError(409, 'last_owner', 'A workspace needs at least one owner');
  }
}

function uniqueHandle(db: DemoDb, name: string): string {
  const base = handleFromName(name);
  const taken = new Set(db.users.map((u) => u.handle));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

// --------------------------------------------------------------------- auth

route('GET', '/api/health', () => ({ status: 'ok', instance: 'in-browser demo', rooms: 0 }));

route('POST', '/api/auth/register', async ({ body }) => {
  const input = registerInput.parse(body);
  const passwordHash = await hashPassword(input.password);
  const user = mutate((db) => {
    if (db.users.some((u) => u.email === input.email)) throw new HttpError(409, 'email_taken', 'An account with that email already exists');
    const u = { id: uuid(), email: input.email, name: input.name, handle: uniqueHandle(db, input.name), passwordHash };
    db.users.push(u);
    const ws = { id: uuid(), name: `${input.name.split(' ')[0]}'s workspace`, createdBy: u.id, createdAt: new Date().toISOString() };
    db.workspaces.push(ws);
    db.members.push({ workspaceId: ws.id, userId: u.id, role: 'owner' });
    return u;
  });
  signIn(user.id);
  return created({ user: toUser(user) });
});

route('POST', '/api/auth/login', async ({ body }) => {
  const input = loginInput.parse(body);
  const row = readDb().users.find((u) => u.email === input.email);
  if (!row || row.passwordHash !== (await hashPassword(input.password))) throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
  signIn(row.id);
  return { user: toUser(row) };
});

route('POST', '/api/auth/logout', () => {
  signOut();
  return { ok: true };
});

route('GET', '/api/auth/me', () => ({ user: toUser(requireUser(readDb())) }));

// --------------------------------------------------------------- workspaces

route('GET', '/api/workspaces', () => {
  const db = readDb();
  const user = requireUser(db);
  const workspaces: Workspace[] = db.members
    .filter((m) => m.userId === user.id)
    .map((m) => db.workspaces.find((w) => w.id === m.workspaceId)!)
    .filter(Boolean)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((w) => ({
      id: w.id,
      name: w.name,
      role: workspaceRole(db, w.id, user.id)!,
      memberCount: db.members.filter((m) => m.workspaceId === w.id).length,
      boardCount: db.boards.filter((b) => b.workspaceId === w.id).length,
      createdAt: w.createdAt,
    }));
  return { workspaces };
});

route('POST', '/api/workspaces', ({ body }) => {
  const input = createWorkspaceInput.parse(body);
  const workspace = mutate((db) => {
    const user = requireUser(db);
    const w = { id: uuid(), name: input.name, createdBy: user.id, createdAt: new Date().toISOString() };
    db.workspaces.push(w);
    db.members.push({ workspaceId: w.id, userId: user.id, role: 'owner' });
    return w;
  });
  return created({ workspace: { id: workspace.id, name: workspace.name, role: 'owner', memberCount: 1, boardCount: 0, createdAt: workspace.createdAt } });
});

route('GET', '/api/workspaces/:workspaceId/members', ({ params }) => {
  const db = readDb();
  requireWorkspaceRole(db, params.workspaceId!, requireUser(db).id, 'viewer');
  return { members: listMembers(db, params.workspaceId!) };
});

route('POST', '/api/workspaces/:workspaceId/members', ({ params, body }) => {
  const workspaceId = params.workspaceId!;
  const db = readDb();
  const user = requireUser(db);
  requireWorkspaceRole(db, workspaceId, user.id, 'owner');
  const input = addMemberInput.parse(body);
  const target = db.users.find((u) => u.email === input.email);
  if (!target) throw new HttpError(404, 'user_not_found', 'No Corkloom account uses that email yet');
  if (workspaceRole(db, workspaceId, target.id)) throw new HttpError(409, 'already_member', 'That person is already a member');
  mutate((d) => d.members.push({ workspaceId, userId: target.id, role: input.role }));
  const name = db.workspaces.find((w) => w.id === workspaceId)?.name ?? 'a workspace';
  notify({ userIds: [target.id], type: 'member_added', actorId: user.id, preview: `added you to ${name} as ${input.role}` });
  return created({ members: listMembers(readDb(), workspaceId) });
});

route('PATCH', '/api/workspaces/:workspaceId/members/:userId', ({ params, body }) => {
  const { workspaceId, userId } = params as { workspaceId: string; userId: string };
  const { role } = updateMemberInput.parse(body);
  const db = readDb();
  requireWorkspaceRole(db, workspaceId, requireUser(db).id, 'owner');
  const member = db.members.find((m) => m.workspaceId === workspaceId && m.userId === userId);
  if (!member) throw notFound('Member');
  member.role = role;
  assertHasOwner(db, workspaceId);
  mutate((d) => {
    d.members = db.members;
  });
  return { members: listMembers(readDb(), workspaceId) };
});

route('DELETE', '/api/workspaces/:workspaceId/members/:userId', ({ params }) => {
  const { workspaceId, userId } = params as { workspaceId: string; userId: string };
  const db = readDb();
  const user = requireUser(db);
  const role = requireWorkspaceRole(db, workspaceId, user.id, 'viewer');
  if (userId !== user.id && !canManage(role)) throw forbidden();
  if (!workspaceRole(db, workspaceId, userId)) throw notFound('Member');
  db.members = db.members.filter((m) => !(m.workspaceId === workspaceId && m.userId === userId));
  assertHasOwner(db, workspaceId);
  mutate((d) => {
    d.members = db.members;
  });
  return { ok: true };
});

// ------------------------------------------------------------------- boards

function boardsFor(db: DemoDb, userId: string, workspaceId?: string) {
  return db.boards
    .filter((b) => (workspaceId ? b.workspaceId === workspaceId : true))
    .map((b) => ({ b, role: workspaceRole(db, b.workspaceId, userId) }))
    .filter((x): x is { b: (typeof db.boards)[number]; role: NonNullable<typeof x.role> } => x.role !== null)
    .sort((x, y) => y.b.updatedAt.localeCompare(x.b.updatedAt))
    .map(({ b, role }) => toBoard(db, b, role));
}

route('GET', '/api/boards', () => {
  const db = readDb();
  return { boards: boardsFor(db, requireUser(db).id).slice(0, 50) };
});

route('GET', '/api/workspaces/:workspaceId/boards', ({ params }) => {
  const db = readDb();
  const user = requireUser(db);
  requireWorkspaceRole(db, params.workspaceId!, user.id, 'viewer');
  return { boards: boardsFor(db, user.id, params.workspaceId) };
});

route('POST', '/api/workspaces/:workspaceId/boards', ({ params, body }) => {
  const workspaceId = params.workspaceId!;
  const db = readDb();
  const user = requireUser(db);
  requireWorkspaceRole(db, workspaceId, user.id, 'editor');
  const input = createBoardInput.parse(body);
  const doc = new Y.Doc();
  applyTemplate(doc, input.template, { createdBy: user.id, origin: SERVER_ORIGIN });
  const now = new Date().toISOString();
  const board = { id: uuid(), workspaceId, name: input.name, description: input.description ?? '', template: input.template, createdBy: user.id, createdAt: now, updatedAt: now };
  saveSeed(board.id, Y.encodeStateAsUpdate(doc));
  doc.destroy();
  mutate((d) => d.boards.push(board));
  activitySink.record({ boardId: board.id, actorId: user.id, type: 'board.created', payload: { name: input.name, template: input.template } });
  return created({ board: toBoard(readDb(), board, workspaceRole(db, workspaceId, user.id)!) });
});

route('GET', '/api/boards/:boardId', ({ params }) => {
  const db = readDb();
  const { board, role } = requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  return { board: toBoard(db, board, role) };
});

route('PATCH', '/api/boards/:boardId', ({ params, body }) => {
  const db = readDb();
  const user = requireUser(db);
  const { role } = requireBoardRole(db, params.boardId!, user.id, 'editor');
  const input = updateBoardInput.parse(body);
  const board = mutate((d) => {
    const b = d.boards.find((x) => x.id === params.boardId)!;
    if (input.name !== undefined) b.name = input.name;
    if (input.description !== undefined) b.description = input.description;
    b.updatedAt = new Date().toISOString();
    return b;
  });
  return { board: toBoard(readDb(), board, role) };
});

route('DELETE', '/api/boards/:boardId', ({ params }) => {
  const boardId = params.boardId!;
  const db = readDb();
  requireBoardRole(db, boardId, requireUser(db).id, 'owner');
  mutate((d) => {
    for (const v of d.versions.filter((x) => x.boardId === boardId)) deleteVersionState(v.id);
    d.boards = d.boards.filter((b) => b.id !== boardId);
    d.versions = d.versions.filter((v) => v.boardId !== boardId);
    d.comments = d.comments.filter((c) => c.boardId !== boardId);
    d.activity = d.activity.filter((a) => a.boardId !== boardId);
  });
  deleteSeed(boardId);
  // Like the server closing sockets with 4004: open tabs leave the board.
  emit({ type: 'board-deleted', boardId });
  setTimeout(() => dropReplica(boardId), 500);
  return { ok: true };
});

route('GET', '/api/boards/:boardId/members', ({ params }) => {
  const db = readDb();
  const { board } = requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  return { members: listMembers(db, board.workspaceId) };
});

route('GET', '/api/boards/:boardId/activity', ({ params, query }) => {
  const db = readDb();
  requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  const before = Number(query.get('before')) || Infinity;
  const rows = db.activity
    .filter((a) => a.boardId === params.boardId && a.id < before)
    .sort((a, b) => b.id - a.id)
    .slice(0, 40);
  return { items: rows.map((a) => toActivity(db, a)), nextCursor: rows.length === 40 ? rows[rows.length - 1]!.id : null };
});

// ----------------------------------------------------------------- comments

route('GET', '/api/boards/:boardId/cards/:cardId/comments', ({ params }) => {
  const db = readDb();
  requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  const comments = db.comments
    .filter((c) => c.boardId === params.boardId && c.cardId === params.cardId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => toComment(db, c));
  return { comments };
});

route('POST', '/api/boards/:boardId/cards/:cardId/comments', async ({ params, body }) => {
  const user = requireUser(readDb());
  const { body: text } = createCommentInput.parse(body);
  return created({ comment: await createComment(params.boardId!, params.cardId!, user.id, text) });
});

route('DELETE', '/api/boards/:boardId/comments/:commentId', async ({ params }) => {
  await deleteComment(params.boardId!, params.commentId!, requireUser(readDb()).id);
  return { ok: true };
});

// ----------------------------------------------------------------- versions

route('GET', '/api/boards/:boardId/versions', ({ params }) => {
  const db = readDb();
  requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  const versions = db.versions
    .filter((v) => v.boardId === params.boardId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map((v) => toVersion(db, v));
  return { versions };
});

route('POST', '/api/boards/:boardId/versions', async ({ params, body }) => {
  const boardId = params.boardId!;
  const user = requireUser(readDb());
  requireBoardRole(readDb(), boardId, user.id, 'editor');
  const { name } = createVersionInput.parse(body);
  const id = await withReplica(boardId, (doc) => createVersion(boardId, doc, { name, kind: 'manual', userId: user.id }));
  if (!id) throw notFound('Board');
  activitySink.record({ boardId, actorId: user.id, type: 'version.created', payload: { versionId: id, name } });
  return created({ id });
});

route('GET', '/api/boards/:boardId/versions/:versionId/state', ({ params }) => {
  const db = readDb();
  requireBoardRole(db, params.boardId!, requireUser(db).id, 'viewer');
  const state = db.versions.some((v) => v.id === params.versionId && v.boardId === params.boardId) ? loadVersionState(params.versionId!) : null;
  if (!state) throw notFound('Version');
  return new Response(new Uint8Array(state), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
});

route('POST', '/api/boards/:boardId/versions/:versionId/restore', async ({ params }) => {
  const { boardId, versionId } = params as { boardId: string; versionId: string };
  const db = readDb();
  const user = requireUser(db);
  requireBoardRole(db, boardId, user.id, 'editor');
  const version = db.versions.find((v) => v.id === versionId && v.boardId === boardId);
  const state = version ? loadVersionState(versionId) : null;
  if (!version || !state) throw notFound('Version');
  const ok = await withReplica(boardId, (doc) => {
    createVersion(boardId, doc, { name: `Before restoring “${version.name}”`, kind: 'pre-restore', userId: user.id });
    // Minimal CRDT operations on the "server" replica, so they merge with anyone editing right now.
    const source = docFromUpdate(state);
    restoreDocContent(doc, source, SERVER_ORIGIN);
    source.destroy();
    return true;
  });
  if (!ok) throw notFound('Board');
  activitySink.record({ boardId, actorId: user.id, type: 'version.restored', payload: { versionId, name: version.name } });
  return { ok: true };
});

// ------------------------------------------------------------ notifications

route('GET', '/api/notifications', () => {
  const db = readDb();
  const user = requireUser(db);
  const mine = db.notifications.filter((n) => n.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { items: mine.slice(0, 30).map((n) => toNotification(db, n)), unread: mine.filter((n) => !n.readAt).length };
});

route('POST', '/api/notifications/read-all', () => {
  mutate((db) => {
    const user = requireUser(db);
    for (const n of db.notifications) if (n.userId === user.id && !n.readAt) n.readAt = new Date().toISOString();
  });
  return { ok: true };
});

route('POST', '/api/notifications/:id/read', ({ params }) => {
  mutate((db) => {
    const user = requireUser(db);
    const n = db.notifications.find((x) => x.id === params.id && x.userId === user.id);
    if (n && !n.readAt) n.readAt = new Date().toISOString();
  });
  return { ok: true };
});

// ------------------------------------------------------------------ install

const isZodError = (err: unknown): err is { issues: { path: PropertyKey[]; message: string }[] } =>
  err instanceof Error && err.name === 'ZodError' && Array.isArray((err as { issues?: unknown }).issues);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function handle(method: string, url: URL, body: unknown): Promise<Response> {
  // A little latency so loading states look as they do against a real server.
  await sleep(25 + Math.random() * 60);
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1]!)]));
    try {
      const result = await r.handler({ params, query: url.searchParams, body });
      return result instanceof Response ? result : json(200, result);
    } catch (err) {
      if (isZodError(err)) {
        const first = err.issues[0];
        return json(400, { error: 'invalid_request', message: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request' });
      }
      if (err instanceof HttpError) return json(err.status, { error: err.code, message: err.message });
      console.error(err);
      return json(500, { error: 'internal', message: 'Something went wrong' });
    }
  }
  return json(404, { error: 'not_found', message: `Route ${method} ${url.pathname} not found` });
}

export function installFetch(): void {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const text = typeof init?.body === 'string' ? init.body : null;
    return handle(method, url, text ? (JSON.parse(text) as unknown) : undefined);
  };
}
