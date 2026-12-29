import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import {
  addCard,
  addChecklistItem,
  addColumn,
  deleteColumn,
  deleteLabel,
  getCard,
  getCardsByColumn,
  getColumns,
  moveCard,
  moveColumn,
  removeChecklistItem,
  setCardDescription,
  toggleCardAssignee,
  toggleCardLabel,
  updateCard,
  updateChecklistItem,
  upsertLabel,
} from '../src/index.js';
import { fork, json, sync } from './helpers.js';

function board() {
  const doc = new Y.Doc();
  const todo = addColumn(doc, { title: 'To do' });
  const doing = addColumn(doc, { title: 'Doing' });
  const done = addColumn(doc, { title: 'Done' });
  return { doc, todo, doing, done };
}

const titles = (doc: Y.Doc, col: string) => (getCardsByColumn(doc).get(col) ?? []).map((c) => c.title);

describe('kanban document operations', () => {
  it('adds columns in order and reorders them', () => {
    const { doc, done } = board();
    expect(getColumns(doc).map((c) => c.title)).toEqual(['To do', 'Doing', 'Done']);
    moveColumn(doc, done, 0);
    expect(getColumns(doc).map((c) => c.title)).toEqual(['Done', 'To do', 'Doing']);
  });

  it('adds, moves and reorders cards', () => {
    const { doc, todo, doing } = board();
    const a = addCard(doc, { columnId: todo, title: 'A' });
    addCard(doc, { columnId: todo, title: 'B' });
    addCard(doc, { columnId: todo, title: 'C', index: 0 });
    expect(titles(doc, todo)).toEqual(['C', 'A', 'B']);
    moveCard(doc, a, todo, 2);
    expect(titles(doc, todo)).toEqual(['C', 'B', 'A']);
    moveCard(doc, a, doing, 0);
    expect(titles(doc, todo)).toEqual(['C', 'B']);
    expect(titles(doc, doing)).toEqual(['A']);
  });

  it('edits card details', () => {
    const { doc, todo } = board();
    const id = addCard(doc, { columnId: todo, title: 'Draft', checklist: [{ text: 'one' }] });
    const label = upsertLabel(doc, { name: 'Bug', color: '#f00' });
    updateCard(doc, id, { title: 'Final', dueDate: '2027-01-15' });
    setCardDescription(doc, id, '# Hello\nworld');
    toggleCardLabel(doc, id, label);
    toggleCardAssignee(doc, id, 'user-1');
    const item = addChecklistItem(doc, id, 'two')!;
    updateChecklistItem(doc, id, item, { done: true });
    const card = getCard(doc, id)!;
    expect(card).toMatchObject({ title: 'Final', dueDate: '2027-01-15', description: '# Hello\nworld', labels: [label], assignees: ['user-1'] });
    expect(card.checklist.map((i) => [i.text, i.done])).toEqual([['one', false], ['two', true]]);
    removeChecklistItem(doc, id, item);
    deleteLabel(doc, label);
    expect(getCard(doc, id)!.checklist).toHaveLength(1);
    expect(getCard(doc, id)!.labels).toEqual([]);
  });

  it('deleting a column deletes its cards', () => {
    const { doc, todo, doing } = board();
    addCard(doc, { columnId: todo, title: 'gone' });
    addCard(doc, { columnId: doing, title: 'kept' });
    deleteColumn(doc, todo);
    expect(getColumns(doc)).toHaveLength(2);
    expect([...getCardsByColumn(doc).values()].flat().map((c) => c.title)).toEqual(['kept']);
  });
});

describe('kanban concurrent editing converges', () => {
  it('concurrent moves of the same card resolve to a single position', () => {
    const { doc: a, todo, doing, done } = board();
    const card = addCard(a, { columnId: todo, title: 'contested' });
    const b = fork(a);
    moveCard(a, card, doing, 0);
    moveCard(b, card, done, 0);
    sync(a, b);
    expect(json(a)).toEqual(json(b));
    const everywhere = [...getCardsByColumn(a).values()].flat().filter((c) => c.id === card);
    expect(everywhere).toHaveLength(1); // never duplicated
  });

  it('concurrent inserts at the same index keep both cards in a stable order', () => {
    const { doc: a, todo } = board();
    addCard(a, { columnId: todo, title: 'first' });
    const b = fork(a);
    addCard(a, { columnId: todo, title: 'from A', index: 1 });
    addCard(b, { columnId: todo, title: 'from B', index: 1 });
    sync(a, b);
    expect(titles(a, todo)).toEqual(titles(b, todo));
    expect(titles(a, todo)).toHaveLength(3);
    expect(titles(a, todo)[0]).toBe('first');
  });

  it('merges concurrent field edits on the same card', () => {
    const { doc: a, todo } = board();
    const id = addCard(a, { columnId: todo, title: 'Card', description: 'hello world' });
    const b = fork(a);
    updateCard(a, id, { title: 'Renamed by A' });
    updateCard(b, id, { dueDate: '2027-03-01' });
    toggleCardAssignee(a, id, 'ava');
    toggleCardAssignee(b, id, 'leo');
    setCardDescription(a, id, 'hello brave world');
    setCardDescription(b, id, 'hello world!');
    sync(a, b);
    const card = getCard(b, id)!;
    expect(card.title).toBe('Renamed by A');
    expect(card.dueDate).toBe('2027-03-01');
    expect(card.assignees).toEqual(['ava', 'leo']);
    expect(card.description).toBe('hello brave world!');
    expect(json(a)).toEqual(json(b));
  });

  it('a card moved into a concurrently deleted column falls back to the first column', () => {
    const { doc: a, todo, doing } = board();
    const id = addCard(a, { columnId: todo, title: 'orphan?' });
    const b = fork(a);
    deleteColumn(a, doing);
    moveCard(b, id, doing, 0);
    sync(a, b);
    expect(titles(a, todo)).toEqual(['orphan?']);
    expect(titles(b, todo)).toEqual(['orphan?']);
  });

  it('three peers with interleaved offline edits converge', () => {
    const { doc: a, todo, doing } = board();
    const b = fork(a);
    const c = fork(a);
    for (let i = 0; i < 20; i++) {
      addCard(a, { columnId: todo, title: `a${i}`, index: i % 3 });
      addCard(b, { columnId: doing, title: `b${i}`, index: 0 });
      addCard(c, { columnId: todo, title: `c${i}`, index: i });
    }
    const someA = getCardsByColumn(a).get(todo)![5]!.id;
    moveCard(a, someA, doing, 3);
    sync(a, b);
    sync(b, c);
    sync(a, c);
    expect(json(a)).toEqual(json(b));
    expect(json(b)).toEqual(json(c));
    expect([...getCardsByColumn(a).values()].flat()).toHaveLength(60);
  });
});
