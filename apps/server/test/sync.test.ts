import { addCard, addColumn, getCardsByColumn, getColumns, moveCard, updateCard } from '@corkloom/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
import { ORIGIN, type TestServer, canonical, connect, handshakeStatus, resetDatabase, setupBoard, sleep, startServer, synced, waitFor } from './helpers.js';

let srv: TestServer;
let s: Awaited<ReturnType<typeof setupBoard>>;

const allTitles = (doc: Y.Doc) =>
  [...getCardsByColumn(doc).values()]
    .flat()
    .map((c) => c.title)
    .sort();

beforeAll(async () => {
  await resetDatabase();
  srv = await startServer();
  s = await setupBoard(srv.url);
});
afterAll(() => srv.close());

describe('WebSocket authentication', () => {
  it('rejects the upgrade without a session', async () => {
    expect(await handshakeStatus(`${srv.wsUrl}/${s.boardId}`, { origin: ORIGIN })).toBe(401);
  });

  it('rejects non-members, unknown boards and foreign origins', async () => {
    expect(await handshakeStatus(`${srv.wsUrl}/${s.boardId}`, { origin: ORIGIN, cookie: s.outsider.cookie })).toBe(403);
    expect(await handshakeStatus(`${srv.wsUrl}/00000000-0000-4000-8000-000000000000`, { origin: ORIGIN, cookie: s.owner.cookie })).toBe(404);
    expect(await handshakeStatus(`${srv.wsUrl}/not-a-uuid`, { origin: ORIGIN, cookie: s.owner.cookie })).toBe(404);
    expect(await handshakeStatus(`${srv.wsUrl}/${s.boardId}`, { origin: 'https://evil.example', cookie: s.owner.cookie })).toBe(403);
  });

  it('accepts members', async () => {
    expect(await handshakeStatus(`${srv.wsUrl}/${s.boardId}`, { origin: ORIGIN, cookie: s.viewer.cookie })).toBe(101);
  });
});

describe('real-time sync', () => {
  it('loads the template state and converges two clients editing concurrently', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.owner);
    const b = connect(srv.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    expect(getColumns(a.doc).map((c) => c.title)).toEqual(['To do', 'Doing', 'Done']);

    const col = getColumns(a.doc)[0]!.id;
    for (let i = 0; i < 10; i++) {
      addCard(a.doc, { columnId: col, title: `A${i}`, index: 0 });
      addCard(b.doc, { columnId: col, title: `B${i}`, index: 1 });
    }
    await waitFor(() => allTitles(a.doc).length === 20 && allTitles(b.doc).length === 20, 5000, 'cards on both');
    await waitFor(() => canonical(a.doc) === canonical(b.doc));
    const order = (d: Y.Doc) => getCardsByColumn(d).get(col)!.map((c) => c.id);
    expect(order(a.doc)).toEqual(order(b.doc));
    a.close();
    b.close();
  });

  it('shares awareness (presence) between clients', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.owner);
    const b = connect(srv.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    a.provider.awareness.setLocalStateField('cursor', { x: 10, y: 20 });
    await waitFor(() =>
      [...b.provider.awareness.getStates().values()].some((st) => (st.cursor as { x: number } | undefined)?.x === 10 && (st.user as { id: string }).id === s.owner.user!.id),
    );
    a.close();
    await waitFor(() => ![...b.provider.awareness.getStates().values()].some((st) => (st.user as { id: string } | undefined)?.id === s.owner.user!.id), 5000, 'presence removed');
    b.close();
  });

  it('drops presence that impersonates another user', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.editor);
    const b = connect(srv.wsUrl, s.boardId, s.owner);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    a.provider.awareness.setLocalStateField('user', { id: s.owner.user!.id, name: 'Not really the owner' });
    await sleep(300);
    const names = [...b.provider.awareness.getStates().values()].map((st) => (st.user as { name?: string } | undefined)?.name);
    expect(names).not.toContain('Not really the owner');
    a.close();
    b.close();
  });

  it('gives viewers read-only sync', async () => {
    const editor = connect(srv.wsUrl, s.boardId, s.editor);
    const viewer = connect(srv.wsUrl, s.boardId, s.viewer);
    await Promise.all([synced(editor.provider), synced(viewer.provider)]);
    const col = getColumns(editor.doc)[0]!.id;

    // Viewer receives live updates...
    addCard(editor.doc, { columnId: col, title: 'from editor' });
    await waitFor(() => allTitles(viewer.doc).includes('from editor'));

    // ...but their own edits are never accepted by the server.
    addCard(viewer.doc, { columnId: col, title: 'viewer vandalism' });
    await sleep(300);
    expect(allTitles(editor.doc)).not.toContain('viewer vandalism');
    const room = srv.server.ctx.rooms.peek(s.boardId)!;
    expect(allTitles(room.doc)).not.toContain('viewer vandalism');

    // Even after reconnecting (which replays the viewer's local state).
    viewer.provider.disconnect();
    viewer.provider.connect();
    await synced(viewer.provider);
    await sleep(300);
    expect(allTitles(room.doc)).not.toContain('viewer vandalism');
    editor.close();
    viewer.close();
  });

  it('merges edits made while a client was offline', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.owner);
    const b = connect(srv.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    const [todo, doing] = getColumns(a.doc).map((c) => c.id) as [string, string];
    const shared = addCard(a.doc, { columnId: todo, title: 'shared card' });
    await waitFor(() => allTitles(b.doc).includes('shared card'));

    b.provider.disconnect();
    updateCard(b.doc, shared, { dueDate: '2027-02-02' });
    addCard(b.doc, { columnId: doing, title: 'written offline' });
    updateCard(a.doc, shared, { title: 'shared card (renamed online)' });
    moveCard(a.doc, shared, doing, 0);
    await sleep(100);
    expect(allTitles(a.doc)).not.toContain('written offline');

    b.provider.connect();
    await waitFor(() => allTitles(a.doc).includes('written offline') && allTitles(b.doc).includes('shared card (renamed online)'));
    const cardA = getCardsByColumn(a.doc).get(doing)!.find((c) => c.id === shared)!;
    expect(cardA).toMatchObject({ title: 'shared card (renamed online)', dueDate: '2027-02-02' });
    expect(canonical(a.doc)).toBe(canonical(b.doc));
    a.close();
    b.close();
  });
});

describe('persistence', () => {
  it('round-trips through Postgres after the room is unloaded and the server restarts', async () => {
    const board = await s.owner.post<{ board: { id: string } }>(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Persist me' });
    const boardId = board.body.board.id;
    const first = await startServer();
    const a = connect(first.wsUrl, boardId, s.owner);
    await synced(a.provider);
    const col = addColumn(a.doc, { title: 'Durable column' });
    addCard(a.doc, { columnId: col, title: 'durable card', description: 'survives restarts' });
    await sleep(100);
    a.close();
    // Room unloads after ROOM_IDLE_MS (50ms in tests) and flushes.
    await waitFor(() => !first.server.ctx.rooms.peek(boardId), 3000, 'room unload');
    await first.close();

    // A brand-new server process loads the board purely from Postgres.
    const second = await startServer();
    try {
      const b = connect(second.wsUrl, boardId, s.editor);
      await synced(b.provider);
      expect(getColumns(b.doc).map((c) => c.title)).toContain('Durable column');
      const card = getCardsByColumn(b.doc).get(col)![0]!;
      expect(card).toMatchObject({ title: 'durable card', description: 'survives restarts' });
      b.close();
    } finally {
      await second.close();
    }
  });

  it('compacts the update log without losing data', async () => {
    const small = await startServer({ COMPACT_THRESHOLD: '5', PERSIST_DEBOUNCE_MS: '0' });
    try {
      const board = await s.owner.post<{ board: { id: string } }>(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Compaction' });
      const boardId = board.body.board.id;
      const a = connect(small.wsUrl, boardId, s.owner);
      await synced(a.provider);
      const col = getColumns(a.doc)[0]!.id;
      for (let i = 0; i < 30; i++) {
        addCard(a.doc, { columnId: col, title: `card ${i}` });
        await sleep(15);
      }
      await sleep(300);
      a.close();
      await waitFor(() => !small.server.ctx.rooms.peek(boardId), 3000, 'room unload');
      await small.server.ctx.persistence.compact(boardId);
      const { rows } = await small.server.pool.query<{ count: string }>('select count(*) from board_updates where board_id = $1', [boardId]);
      expect(Number(rows[0]!.count)).toBe(1);
      const b = connect(small.wsUrl, boardId, s.owner);
      await synced(b.provider);
      expect(getCardsByColumn(b.doc).get(col)).toHaveLength(30);
      b.close();
    } finally {
      await small.close();
    }
  });
});

describe('authorisation changes', () => {
  it('disconnects a live socket when the member is demoted, and the reconnection is read-only', async () => {
    const board = await s.owner.post<{ board: { id: string } }>(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Demotion' });
    const boardId = board.body.board.id;
    const editor = connect(srv.wsUrl, boardId, s.editor);
    const owner = connect(srv.wsUrl, boardId, s.owner);
    await Promise.all([synced(editor.provider), synced(owner.provider)]);
    const closes: number[] = [];
    editor.provider.on('connection-close', (event) => {
      if (event) closes.push(event.code);
    });
    const res = await s.owner.request('PATCH', `/api/workspaces/${s.workspaceId}/members/${s.editor.user!.id}`, { role: 'viewer' });
    expect(res.status).toBe(200);
    await waitFor(() => closes.includes(4003), 3000, 'socket closed with 4003');
    await waitFor(() => editor.provider.wsconnected, 3000, 'reconnected');
    const col = getColumns(editor.doc)[0]!.id;
    addCard(editor.doc, { columnId: col, title: 'after demotion' });
    await sleep(300);
    expect(allTitles(owner.doc)).not.toContain('after demotion');
    await s.owner.request('PATCH', `/api/workspaces/${s.workspaceId}/members/${s.editor.user!.id}`, { role: 'editor' });
    editor.close();
    owner.close();
  });
});
