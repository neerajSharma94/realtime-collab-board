import { addCard, addShape, getCardsByColumn, getColumns, getShapes } from '@corkloom/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as Y from 'yjs';
import { type TestServer, canonical, connect, resetDatabase, setupBoard, sleep, startServer, synced, waitFor } from './helpers.js';

let one: TestServer;
let two: TestServer;
let s: Awaited<ReturnType<typeof setupBoard>>;

const titles = (doc: Y.Doc) =>
  [...getCardsByColumn(doc).values()]
    .flat()
    .map((c) => c.title)
    .sort();

beforeAll(async () => {
  await resetDatabase();
  one = await startServer({ INSTANCE_ID: 'test-one' });
  two = await startServer({ INSTANCE_ID: 'test-two' });
  s = await setupBoard(one.url);
});
afterAll(async () => {
  await one.close();
  await two.close();
});

describe('horizontal scale: two instances sharing rooms through Redis', () => {
  it('clients on different instances converge', async () => {
    const a = connect(one.wsUrl, s.boardId, s.owner);
    const b = connect(two.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    const col = getColumns(a.doc)[0]!.id;
    for (let i = 0; i < 15; i++) {
      addCard(a.doc, { columnId: col, title: `one-${i}`, index: 0 });
      addCard(b.doc, { columnId: col, title: `two-${i}`, index: 0 });
    }
    addShape(b.doc, { type: 'sticky', text: 'from instance two' });
    await waitFor(() => titles(a.doc).length === 30 && titles(b.doc).length === 30, 5000, 'cross-instance cards');
    await waitFor(() => getShapes(a.doc).some((sh) => sh.text === 'from instance two'));
    await waitFor(() => canonical(a.doc) === canonical(b.doc));
    a.close();
    b.close();
  });

  it('relays presence across instances', async () => {
    const a = connect(one.wsUrl, s.boardId, s.owner);
    const b = connect(two.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    b.provider.awareness.setLocalStateField('cursor', { x: 42, y: 7 });
    await waitFor(() => [...a.provider.awareness.getStates().values()].some((st) => (st.cursor as { x: number } | undefined)?.x === 42));
    b.close();
    await waitFor(() => ![...a.provider.awareness.getStates().values()].some((st) => (st.cursor as { x: number } | undefined)?.x === 42), 5000, 'presence removal relayed');
    a.close();
  });

  it('each update is persisted exactly once (by the receiving instance)', async () => {
    const board = await s.owner.post<{ board: { id: string } }>(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Persist once' });
    const boardId = board.body.board.id;
    const a = connect(one.wsUrl, boardId, s.owner);
    const b = connect(two.wsUrl, boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    const before = await one.server.pool.query<{ count: string }>('select count(*) from board_updates where board_id = $1', [boardId]);
    const col = getColumns(a.doc)[0]!.id;
    addCard(a.doc, { columnId: col, title: 'single write' });
    await waitFor(() => titles(b.doc).includes('single write'));
    await sleep(200);
    const after = await one.server.pool.query<{ count: string }>('select count(*) from board_updates where board_id = $1', [boardId]);
    expect(Number(after.rows[0]!.count) - Number(before.rows[0]!.count)).toBe(1);
    a.close();
    b.close();
  });

  it('a late-joining instance catches up on updates not yet flushed to Postgres', async () => {
    const slow = await startServer({ INSTANCE_ID: 'test-slow-writer', PERSIST_DEBOUNCE_MS: '60000' });
    try {
      const board = await s.owner.post<{ board: { id: string } }>(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Late join' });
      const boardId = board.body.board.id;
      const a = connect(slow.wsUrl, boardId, s.owner);
      await synced(a.provider);
      const col = getColumns(a.doc)[0]!.id;
      addCard(a.doc, { columnId: col, title: 'only in memory' });
      await sleep(100);
      const { rows } = await slow.server.pool.query<{ count: string }>('select count(*) from board_updates where board_id = $1', [boardId]);
      expect(Number(rows[0]!.count)).toBe(1); // just the template row
      // Instance two loads the room: Postgres lacks the card, but the Redis SyncStep1/2 exchange fills the gap.
      const b = connect(two.wsUrl, boardId, s.editor);
      await synced(b.provider);
      await waitFor(() => titles(b.doc).includes('only in memory'), 5000, 'catch-up via redis');
      a.close();
      b.close();
    } finally {
      await slow.close();
    }
  });

  it('serves online counts from shared Redis presence', async () => {
    const a = connect(one.wsUrl, s.boardId, s.owner);
    const b = connect(two.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    await sleep(100);
    const res = await s.viewer.get<{ board: { onlineCount: number } }>(`/api/boards/${s.boardId}`);
    expect(res.body.board.onlineCount).toBe(2);
    a.close();
    b.close();
  });
});
