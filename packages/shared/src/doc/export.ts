import type * as Y from 'yjs';
import { getCardsByColumn, getColumns, getLabels } from './kanban.js';
import type { CardData, ColumnData, LabelData, ShapeData } from './schema.js';
import { getShapes } from './whiteboard.js';

export interface BoardExport {
  format: 'corkloom.board';
  version: 1;
  exportedAt: string;
  name: string;
  labels: LabelData[];
  columns: (ColumnData & { cards: CardData[] })[];
  shapes: ShapeData[];
}

/** Plain-JSON view of a board document (used for export and server-side summaries). */
export function exportBoard(doc: Y.Doc, name: string): BoardExport {
  const byColumn = getCardsByColumn(doc);
  return {
    format: 'corkloom.board',
    version: 1,
    exportedAt: new Date().toISOString(),
    name,
    labels: getLabels(doc),
    columns: getColumns(doc).map((c) => ({ ...c, cards: byColumn.get(c.id) ?? [] })),
    shapes: getShapes(doc),
  };
}

export interface BoardStats {
  columns: number;
  cards: number;
  shapes: number;
  completedChecklistItems: number;
  checklistItems: number;
}

export function boardStats(doc: Y.Doc): BoardStats {
  const byColumn = getCardsByColumn(doc);
  let cards = 0;
  let done = 0;
  let total = 0;
  for (const list of byColumn.values()) {
    cards += list.length;
    for (const c of list) {
      total += c.checklist.length;
      done += c.checklist.filter((i) => i.done).length;
    }
  }
  return { columns: byColumn.size, cards, shapes: getShapes(doc).length, completedChecklistItems: done, checklistItems: total };
}
