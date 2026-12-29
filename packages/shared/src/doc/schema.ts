import * as Y from 'yjs';

/**
 * Board document layout (one Y.Doc per board):
 *
 *   columns : Y.Map<columnId, Y.Map>   { id, title, rank, color }
 *   cards   : Y.Map<cardId,  Y.Map>    { id, title, description: Y.Text,
 *                                        position: { columnId, rank },
 *                                        labels: Y.Map<labelId,true>,
 *                                        assignees: Y.Map<userId,true>,
 *                                        dueDate, checklist: Y.Array<Y.Map>,
 *                                        commentCount, createdAt, createdBy }
 *   labels  : Y.Map<labelId, { id, name, color }>
 *   shapes  : Y.Map<shapeId, Y.Map>    whiteboard elements (see ShapeData)
 *   meta    : Y.Map<string, unknown>   { template, createdAt }
 *
 * Design notes:
 * - Collections are maps keyed by id (not Y.Arrays) and ordered with
 *   fractional ranks, so a move rewrites one field instead of delete+insert
 *   (which would duplicate an item under concurrent moves).
 * - A card's position is a single atomic value: concurrent moves of the same
 *   card resolve last-writer-wins to one coherent (column, rank) pair.
 * - Set-like fields (labels, assignees) are maps so concurrent add/remove of
 *   different members merge instead of overwriting each other.
 * - Descriptions are Y.Text so two people can edit the same card's markdown.
 */
export const ROOT_KEYS = ['columns', 'cards', 'labels', 'shapes', 'meta'] as const;
export type RootKey = (typeof ROOT_KEYS)[number];

/** Transaction origin used for local user edits (tracked by Y.UndoManager). */
export const LOCAL_ORIGIN = 'corkloom:local';
/** Transaction origin used for edits made by the server (restores, counters). */
export const SERVER_ORIGIN = 'corkloom:server';

export function getColumnsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap('columns');
}
export function getCardsMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap('cards');
}
export function getLabelsMap(doc: Y.Doc): Y.Map<LabelData> {
  return doc.getMap('labels');
}
export function getShapesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap('shapes');
}
export function getMetaMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('meta');
}

/** The shared types an undo manager should track. */
export function undoScope(doc: Y.Doc): Y.AbstractType<unknown>[] {
  return [getColumnsMap(doc), getCardsMap(doc), getLabelsMap(doc), getShapesMap(doc)] as Y.AbstractType<unknown>[];
}

export interface LabelData {
  id: string;
  name: string;
  color: string;
}

export interface ColumnData {
  id: string;
  title: string;
  rank: string;
  color: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface CardPosition {
  columnId: string;
  rank: string;
}

export interface CardData {
  id: string;
  title: string;
  description: string;
  columnId: string;
  rank: string;
  labels: string[];
  assignees: string[];
  dueDate: string | null;
  checklist: ChecklistItem[];
  commentCount: number;
  createdAt: string;
  createdBy: string;
}

export type ShapeType = 'sticky' | 'rect' | 'ellipse' | 'diamond' | 'text' | 'arrow' | 'draw';

export interface ConnectorEnd {
  /** Shape the endpoint is attached to (follows the shape when it moves). */
  shapeId: string | null;
  x: number;
  y: number;
}

export interface ShapeData {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  text: string;
  fontSize: number;
  /** Fractional rank for z-order. */
  z: string;
  /** Freehand: flat [x0, y0, x1, y1, ...] relative to (x, y). */
  points?: number[];
  /** Arrow endpoints. */
  start?: ConnectorEnd;
  end?: ConnectorEnd;
  createdBy: string;
}

export function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
export function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function readColumn(m: Y.Map<unknown>): ColumnData {
  return {
    id: str(m.get('id')),
    title: str(m.get('title'), 'Untitled'),
    rank: str(m.get('rank'), 'i'),
    color: str(m.get('color'), '#6B7280'),
  };
}

export function readCard(m: Y.Map<unknown>): CardData {
  const pos = (m.get('position') ?? {}) as Partial<CardPosition>;
  const desc = m.get('description');
  const labels = m.get('labels');
  const assignees = m.get('assignees');
  const checklist = m.get('checklist');
  return {
    id: str(m.get('id')),
    title: str(m.get('title')),
    description: desc instanceof Y.Text ? desc.toString() : str(desc),
    columnId: str(pos.columnId),
    rank: str(pos.rank, 'i'),
    labels: labels instanceof Y.Map ? [...labels.keys()].sort() : [],
    assignees: assignees instanceof Y.Map ? [...assignees.keys()].sort() : [],
    dueDate: typeof m.get('dueDate') === 'string' ? (m.get('dueDate') as string) : null,
    checklist:
      checklist instanceof Y.Array
        ? (checklist.toArray() as unknown[])
            .filter((i): i is Y.Map<unknown> => i instanceof Y.Map)
            .map((i) => ({ id: str(i.get('id')), text: str(i.get('text')), done: i.get('done') === true }))
        : [],
    commentCount: num(m.get('commentCount')),
    createdAt: str(m.get('createdAt')),
    createdBy: str(m.get('createdBy')),
  };
}

export function readShape(m: Y.Map<unknown>): ShapeData {
  const shape: ShapeData = {
    id: str(m.get('id')),
    type: str(m.get('type'), 'rect') as ShapeType,
    x: num(m.get('x')),
    y: num(m.get('y')),
    w: num(m.get('w'), 100),
    h: num(m.get('h'), 100),
    fill: str(m.get('fill'), 'transparent'),
    stroke: str(m.get('stroke'), '#1E1B2E'),
    strokeWidth: num(m.get('strokeWidth'), 2),
    text: str(m.get('text')),
    fontSize: num(m.get('fontSize'), 18),
    z: str(m.get('z'), 'i'),
    createdBy: str(m.get('createdBy')),
  };
  const points = m.get('points');
  if (Array.isArray(points)) shape.points = points as number[];
  const start = m.get('start');
  if (start && typeof start === 'object') shape.start = start as ConnectorEnd;
  const end = m.get('end');
  if (end && typeof end === 'object') shape.end = end as ConnectorEnd;
  return shape;
}
