import { addCard, getCard, getCardsByColumn, getColumns, moveCard, toggleCardAssignee, updateCard } from '@corkloom/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ORIGIN, type TestServer, connect, resetDatabase, setupBoard, sleep, startServer, synced, waitFor } from './helpers.js';

let srv: TestServer;
let s: Awaited<ReturnType<typeof setupBoard>>;

const titles = (doc: Y.Doc) =>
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

/** Read server-sent events for a user until `predicate` matches one. */
async function nextEvent(cookie: string, predicate: (e: { type: string; notification?: { type: string; preview: string } }) => boolean) {
  const controller = new AbortController();
  const res = await fetch(`${srv.url}/api/stream`, { headers: { cookie, origin: ORIGIN }, signal: controller.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const ready = sleep(150);
  const found = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('stream ended');
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop()!;
      for (const p of parts) {
        const line = p.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        const event = JSON.parse(line.slice(6));
        if (predicate(event)) {
          controller.abort();
          return event;
        }
      }
    }
  })();
  return { ready, found };
}

describe('comments, mentions and notifications', () => {
  it('stores comments, updates the live comment count and pushes mention notifications', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.owner);
    await synced(a.provider);
    const col = getColumns(a.doc)[0]!.id;
    const cardId = addCard(a.doc, { columnId: col, title: 'Discuss me' });
    toggleCardAssignee(a.doc, cardId, s.viewer.user!.id);
    await sleep(100);

    const mention = await nextEvent(s.editor.cookie, (e) => e.type === 'notification');
    const assigned = await nextEvent(s.viewer.cookie, (e) => e.type === 'notification');
    await Promise.all([mention.ready, assigned.ready]);

    const res = await s.owner.post<{ comment: { mentions: string[]; author: { name: string } } }>(
      `/api/boards/${s.boardId}/cards/${cardId}/comments`,
      { body: `Thoughts @${s.editor.user!.handle}? cc @nobody` },
    );
    expect(res.status).toBe(201);
    expect(res.body.comment.mentions).toEqual([s.editor.user!.handle]);

    const ev = await mention.found;
    expect(ev.notification).toMatchObject({ type: 'mention' });
    expect(ev.notification.preview).toContain('Discuss me');
    const ev2 = await assigned.found;
    expect(ev2.notification).toMatchObject({ type: 'comment' });

    await waitFor(() => getCard(a.doc, cardId)?.commentCount === 1, 3000, 'comment count synced');
    const list = await s.viewer.get<{ comments: unknown[] }>(`/api/boards/${s.boardId}/cards/${cardId}/comments`);
    expect(list.body.comments).toHaveLength(1);

    const notes = await s.editor.get<{ items: { type: string; read: boolean }[]; unread: number }>('/api/notifications');
    expect(notes.body.items.map((n) => n.type)).toEqual(['mention', 'member_added']);
    expect(notes.body.unread).toBe(2);
    await s.editor.post('/api/notifications/read-all');
    expect((await s.editor.get<{ unread: number }>('/api/notifications')).body.unread).toBe(0);
    a.close();
  });
});

describe('activity feed', () => {
  it('attributes CRDT changes to the authenticated user and coalesces bursts', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.editor);
    await synced(a.provider);
    const [todo, doing, done] = getColumns(a.doc).map((c) => c.id) as [string, string, string];
    const card = addCard(a.doc, { columnId: todo, title: 'Track me' });
    await sleep(1700);
    moveCard(a.doc, card, doing, 0);
    moveCard(a.doc, card, done, 0);
    updateCard(a.doc, card, { title: 'Tracked' });
    await waitFor(
      async () => {
        const res = await s.viewer.get<{ items: { type: string }[] }>(`/api/boards/${s.boardId}/activity`);
        return res.body.items.some((i) => i.type === 'card.moved') && res.body.items.some((i) => i.type === 'card.renamed');
      },
      6000,
      'activity rows',
    );
    const res = await s.viewer.get<{ items: { type: string; actor: { id: string }; payload: Record<string, string> }[] }>(`/api/boards/${s.boardId}/activity`);
    const moves = res.body.items.filter((i) => i.type === 'card.moved');
    expect(moves).toHaveLength(1);
    expect(moves[0]!.payload).toMatchObject({ from: 'To do', to: 'Done' });
    expect(moves[0]!.actor.id).toBe(s.editor.user!.id);
    expect(res.body.items.some((i) => i.type === 'card.created' && i.payload.title === 'Track me')).toBe(true);
    a.close();
  });
});

describe('version history', () => {
  it('snapshots, previews and restores a version for every connected client', async () => {
    const a = connect(srv.wsUrl, s.boardId, s.owner);
    const b = connect(srv.wsUrl, s.boardId, s.editor);
    await Promise.all([synced(a.provider), synced(b.provider)]);
    const col = getColumns(a.doc)[0]!.id;
    addCard(a.doc, { columnId: col, title: 'before snapshot' });
    await sleep(100);
    const created = await s.owner.post<{ id: string }>(`/api/boards/${s.boardId}/versions`, { name: 'Checkpoint' });
    expect(created.status).toBe(201);
    const snapshotTitles = titles(a.doc);

    addCard(b.doc, { columnId: col, title: 'after snapshot' });
    await waitFor(() => titles(a.doc).includes('after snapshot'));

    const state = await fetch(`${srv.url}/api/boards/${s.boardId}/versions/${created.body.id}/state`, { headers: { cookie: s.viewer.cookie } });
    const preview = new Y.Doc();
    Y.applyUpdate(preview, new Uint8Array(await state.arrayBuffer()));
    expect(titles(preview)).toEqual(snapshotTitles);

    const restored = await s.editor.post(`/api/boards/${s.boardId}/versions/${created.body.id}/restore`);
    expect(restored.status).toBe(200);
    await waitFor(() => !titles(a.doc).includes('after snapshot') && !titles(b.doc).includes('after snapshot'), 3000, 'restore broadcast');
    expect(titles(a.doc)).toEqual(snapshotTitles);

    const versions = await s.viewer.get<{ versions: { kind: string; name: string }[] }>(`/api/boards/${s.boardId}/versions`);
    expect(versions.body.versions.map((v) => v.kind)).toEqual(expect.arrayContaining(['manual', 'pre-restore']));
    a.close();
    b.close();
  });
});
