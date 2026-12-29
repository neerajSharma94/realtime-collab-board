import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import {
  LOCAL_ORIGIN,
  addCard,
  addColumn,
  addShape,
  deleteColumn,
  docFromUpdate,
  getCardsByColumn,
  restoreDocContent,
  setCardDescription,
  undoScope,
  updateCard,
  updateShapes,
} from '../src/index.js';
import { fork, json, sync } from './helpers.js';

describe('version restore', () => {
  it('restores content as CRDT operations that converge on all peers', () => {
    const live = new Y.Doc();
    const col = addColumn(live, { title: 'To do' });
    const card = addCard(live, { columnId: col, title: 'Original', description: 'v1' });
    const shape = addShape(live, { type: 'sticky', x: 5, text: 'note' });
    const snapshot = Y.encodeStateAsUpdate(live);

    const peer = fork(live);
    // Diverge after the snapshot.
    updateCard(live, card, { title: 'Changed' });
    setCardDescription(live, card, 'v2 with edits');
    addColumn(live, { title: 'Extra' });
    updateShapes(live, { [shape]: { x: 500 } });
    addShape(live, { type: 'rect' });
    sync(live, peer);

    restoreDocContent(live, docFromUpdate(snapshot), 'restore');
    expect(json(live)).toEqual(json(docFromUpdate(snapshot)));

    sync(live, peer);
    expect(json(peer)).toEqual(json(live));
  });

  it('brings back deleted columns and cards', () => {
    const live = new Y.Doc();
    const col = addColumn(live, { title: 'Keep me' });
    addCard(live, { columnId: col, title: 'Card' });
    const snapshot = docFromUpdate(Y.encodeStateAsUpdate(live));
    deleteColumn(live, col);
    expect(getCardsByColumn(live).size).toBe(0);
    restoreDocContent(live, snapshot);
    expect([...getCardsByColumn(live).values()].flat().map((c) => c.title)).toEqual(['Card']);
  });

  it('is a no-op when content is already identical', () => {
    const live = new Y.Doc();
    addColumn(live, { title: 'A' });
    const snapshot = docFromUpdate(Y.encodeStateAsUpdate(live));
    const before = Y.encodeStateVector(live);
    restoreDocContent(live, snapshot);
    expect(Y.encodeStateVector(live)).toEqual(before);
  });
});

describe('per-user undo', () => {
  it('undoes only local changes, leaving remote edits intact', () => {
    const a = new Y.Doc();
    const col = addColumn(a, { title: 'Col' });
    const b = fork(a);
    const undo = new Y.UndoManager(undoScope(a), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 0 });

    addCard(a, { columnId: col, title: 'mine' });
    addCard(b, { columnId: col, title: 'theirs' }, 'remote-peer');
    sync(a, b);
    undo.undo();
    const titles = (getCardsByColumn(a).get(col) ?? []).map((c) => c.title);
    expect(titles).toEqual(['theirs']);
    undo.redo();
    expect((getCardsByColumn(a).get(col) ?? []).map((c) => c.title).sort()).toEqual(['mine', 'theirs']);
  });
});
