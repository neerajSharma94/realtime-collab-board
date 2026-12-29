import * as Y from 'yjs';
import { compareRanked, generateKeyBetween, rankForIndex } from '../fractional.js';
import { createId } from '../id.js';
import { applyTextChange } from '../text.js';
import {
  type CardData,
  type ColumnData,
  type LabelData,
  LOCAL_ORIGIN,
  getCardsMap,
  getColumnsMap,
  getLabelsMap,
  readCard,
  readColumn,
} from './schema.js';

type Origin = unknown;

export function getColumns(doc: Y.Doc): ColumnData[] {
  const cols: ColumnData[] = [];
  getColumnsMap(doc).forEach((m) => {
    if (m instanceof Y.Map) cols.push(readColumn(m));
  });
  return cols.sort(compareRanked);
}

export function getLabels(doc: Y.Doc): LabelData[] {
  return [...getLabelsMap(doc).values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getCard(doc: Y.Doc, cardId: string): CardData | null {
  const m = getCardsMap(doc).get(cardId);
  return m instanceof Y.Map ? readCard(m) : null;
}

/**
 * Cards grouped by column, sorted by rank. Cards whose column no longer
 * exists (a column deleted concurrently with a card being moved into it) are
 * deterministically shown in the first column so nothing silently vanishes.
 */
export function getCardsByColumn(doc: Y.Doc): Map<string, CardData[]> {
  const columns = getColumns(doc);
  const out = new Map<string, CardData[]>(columns.map((c) => [c.id, []]));
  const fallback = columns[0]?.id;
  getCardsMap(doc).forEach((m) => {
    if (!(m instanceof Y.Map)) return;
    const card = readCard(m);
    const bucket = out.get(card.columnId) ?? (fallback ? out.get(fallback) : undefined);
    bucket?.push(card);
  });
  for (const list of out.values()) list.sort(compareRanked);
  return out;
}

export interface AddColumnInput {
  title: string;
  color?: string;
  id?: string;
}

export function addColumn(doc: Y.Doc, input: AddColumnInput, origin: Origin = LOCAL_ORIGIN): string {
  const id = input.id ?? createId();
  doc.transact(() => {
    const cols = getColumns(doc);
    const rank = generateKeyBetween(cols.at(-1)?.rank ?? null, null);
    const m = new Y.Map<unknown>();
    m.set('id', id);
    m.set('title', input.title);
    m.set('rank', rank);
    m.set('color', input.color ?? '#6B7280');
    getColumnsMap(doc).set(id, m);
  }, origin);
  return id;
}

export function updateColumn(
  doc: Y.Doc,
  columnId: string,
  patch: Partial<Pick<ColumnData, 'title' | 'color'>>,
  origin: Origin = LOCAL_ORIGIN,
): void {
  const m = getColumnsMap(doc).get(columnId);
  if (!m) return;
  doc.transact(() => {
    if (patch.title !== undefined) m.set('title', patch.title);
    if (patch.color !== undefined) m.set('color', patch.color);
  }, origin);
}

export function moveColumn(doc: Y.Doc, columnId: string, toIndex: number, origin: Origin = LOCAL_ORIGIN): void {
  const m = getColumnsMap(doc).get(columnId);
  if (!m) return;
  doc.transact(() => {
    const others = getColumns(doc).filter((c) => c.id !== columnId);
    m.set('rank', rankForIndex(others, toIndex));
  }, origin);
}

/** Delete a column and every card currently in it. */
export function deleteColumn(doc: Y.Doc, columnId: string, origin: Origin = LOCAL_ORIGIN): void {
  doc.transact(() => {
    const cards = getCardsMap(doc);
    for (const [id, m] of [...cards.entries()]) {
      if (m instanceof Y.Map && readCard(m).columnId === columnId) cards.delete(id);
    }
    getColumnsMap(doc).delete(columnId);
  }, origin);
}

export interface AddCardInput {
  columnId: string;
  title: string;
  description?: string;
  /** Insert position within the column; defaults to the end. */
  index?: number;
  labels?: string[];
  assignees?: string[];
  dueDate?: string | null;
  checklist?: { text: string; done?: boolean }[];
  createdBy?: string;
  createdAt?: string;
  id?: string;
}

export function addCard(doc: Y.Doc, input: AddCardInput, origin: Origin = LOCAL_ORIGIN): string {
  const id = input.id ?? createId();
  doc.transact(() => {
    const inColumn = getCardsByColumn(doc).get(input.columnId) ?? [];
    const rank = rankForIndex(inColumn, input.index ?? inColumn.length);
    const m = new Y.Map<unknown>();
    m.set('id', id);
    m.set('title', input.title);
    m.set('description', new Y.Text(input.description ?? ''));
    m.set('position', { columnId: input.columnId, rank });
    const labels = new Y.Map<boolean>();
    for (const l of input.labels ?? []) labels.set(l, true);
    m.set('labels', labels);
    const assignees = new Y.Map<boolean>();
    for (const a of input.assignees ?? []) assignees.set(a, true);
    m.set('assignees', assignees);
    m.set('dueDate', input.dueDate ?? null);
    const checklist = new Y.Array<Y.Map<unknown>>();
    checklist.push(
      (input.checklist ?? []).map((item) => {
        const im = new Y.Map<unknown>();
        im.set('id', createId());
        im.set('text', item.text);
        im.set('done', item.done ?? false);
        return im;
      }),
    );
    m.set('checklist', checklist);
    m.set('commentCount', 0);
    m.set('createdAt', input.createdAt ?? new Date().toISOString());
    m.set('createdBy', input.createdBy ?? '');
    getCardsMap(doc).set(id, m);
  }, origin);
  return id;
}

/**
 * Move a card to `toIndex` within `toColumnId` (index computed as if the card
 * had already been removed from its current position).
 */
export function moveCard(
  doc: Y.Doc,
  cardId: string,
  toColumnId: string,
  toIndex: number,
  origin: Origin = LOCAL_ORIGIN,
): void {
  const m = getCardsMap(doc).get(cardId);
  if (!m) return;
  doc.transact(() => {
    const target = (getCardsByColumn(doc).get(toColumnId) ?? []).filter((c) => c.id !== cardId);
    m.set('position', { columnId: toColumnId, rank: rankForIndex(target, toIndex) });
  }, origin);
}

export interface CardPatch {
  title?: string;
  dueDate?: string | null;
}

export function updateCard(doc: Y.Doc, cardId: string, patch: CardPatch, origin: Origin = LOCAL_ORIGIN): void {
  const m = getCardsMap(doc).get(cardId);
  if (!m) return;
  doc.transact(() => {
    if (patch.title !== undefined) m.set('title', patch.title);
    if (patch.dueDate !== undefined) m.set('dueDate', patch.dueDate);
  }, origin);
}

export function getCardDescription(doc: Y.Doc, cardId: string): Y.Text | null {
  const d = getCardsMap(doc).get(cardId)?.get('description');
  return d instanceof Y.Text ? d : null;
}

export function setCardDescription(doc: Y.Doc, cardId: string, next: string, origin: Origin = LOCAL_ORIGIN): void {
  const text = getCardDescription(doc, cardId);
  if (!text) return;
  doc.transact(() => applyTextChange(text, next), origin);
}

function toggleInSet(doc: Y.Doc, cardId: string, field: 'labels' | 'assignees', key: string, on: boolean | undefined, origin: Origin) {
  const m = getCardsMap(doc).get(cardId);
  const set = m?.get(field);
  if (!(set instanceof Y.Map)) return;
  doc.transact(() => {
    const enable = on ?? !set.has(key);
    if (enable) set.set(key, true);
    else set.delete(key);
  }, origin);
}

export function toggleCardLabel(doc: Y.Doc, cardId: string, labelId: string, on?: boolean, origin: Origin = LOCAL_ORIGIN): void {
  toggleInSet(doc, cardId, 'labels', labelId, on, origin);
}

export function toggleCardAssignee(doc: Y.Doc, cardId: string, userId: string, on?: boolean, origin: Origin = LOCAL_ORIGIN): void {
  toggleInSet(doc, cardId, 'assignees', userId, on, origin);
}

function getChecklist(doc: Y.Doc, cardId: string): Y.Array<Y.Map<unknown>> | null {
  const c = getCardsMap(doc).get(cardId)?.get('checklist');
  return c instanceof Y.Array ? (c as Y.Array<Y.Map<unknown>>) : null;
}

export function addChecklistItem(doc: Y.Doc, cardId: string, text: string, origin: Origin = LOCAL_ORIGIN): string | null {
  const list = getChecklist(doc, cardId);
  if (!list) return null;
  const id = createId();
  doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set('id', id);
    m.set('text', text);
    m.set('done', false);
    list.push([m]);
  }, origin);
  return id;
}

function findChecklistItem(list: Y.Array<Y.Map<unknown>>, itemId: string): { index: number; item: Y.Map<unknown> } | null {
  const arr = list.toArray();
  const index = arr.findIndex((m) => m.get('id') === itemId);
  return index < 0 ? null : { index, item: arr[index]! };
}

export function updateChecklistItem(
  doc: Y.Doc,
  cardId: string,
  itemId: string,
  patch: { text?: string; done?: boolean },
  origin: Origin = LOCAL_ORIGIN,
): void {
  const list = getChecklist(doc, cardId);
  const found = list && findChecklistItem(list, itemId);
  if (!found) return;
  doc.transact(() => {
    if (patch.text !== undefined) found.item.set('text', patch.text);
    if (patch.done !== undefined) found.item.set('done', patch.done);
  }, origin);
}

export function removeChecklistItem(doc: Y.Doc, cardId: string, itemId: string, origin: Origin = LOCAL_ORIGIN): void {
  const list = getChecklist(doc, cardId);
  const found = list && findChecklistItem(list, itemId);
  if (!list || !found) return;
  doc.transact(() => list.delete(found.index, 1), origin);
}

export function deleteCard(doc: Y.Doc, cardId: string, origin: Origin = LOCAL_ORIGIN): void {
  doc.transact(() => getCardsMap(doc).delete(cardId), origin);
}

export function upsertLabel(doc: Y.Doc, label: Omit<LabelData, 'id'> & { id?: string }, origin: Origin = LOCAL_ORIGIN): string {
  const id = label.id ?? createId();
  doc.transact(() => getLabelsMap(doc).set(id, { id, name: label.name, color: label.color }), origin);
  return id;
}

export function deleteLabel(doc: Y.Doc, labelId: string, origin: Origin = LOCAL_ORIGIN): void {
  doc.transact(() => {
    getLabelsMap(doc).delete(labelId);
    getCardsMap(doc).forEach((m) => {
      const labels = m.get('labels');
      if (labels instanceof Y.Map) labels.delete(labelId);
    });
  }, origin);
}

/** Server-maintained denormalised comment counter shown on card tiles. */
export function setCommentCount(doc: Y.Doc, cardId: string, count: number, origin: Origin): void {
  const m = getCardsMap(doc).get(cardId);
  if (!m) return;
  doc.transact(() => m.set('commentCount', count), origin);
}
