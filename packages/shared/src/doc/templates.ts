import type * as Y from 'yjs';
import { STICKY_COLORS } from '../colors.js';
import { addCard, addColumn, upsertLabel } from './kanban.js';
import { getMetaMap } from './schema.js';
import { addShape } from './whiteboard.js';

export const TEMPLATE_IDS = ['blank', 'sprint', 'retro', 'roadmap'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export interface TemplateInfo {
  id: TemplateId;
  name: string;
  description: string;
  columns: string[];
}

export const TEMPLATES: Record<TemplateId, TemplateInfo> = {
  blank: { id: 'blank', name: 'Blank board', description: 'Three simple columns and an empty canvas.', columns: ['To do', 'Doing', 'Done'] },
  sprint: {
    id: 'sprint',
    name: 'Product sprint',
    description: 'Backlog to shipped, with labels for bugs, features and chores.',
    columns: ['Backlog', 'Ready', 'In progress', 'Review', 'Shipped'],
  },
  retro: {
    id: 'retro',
    name: 'Retrospective',
    description: 'What went well, what to improve, and action items, plus a sticky-note wall.',
    columns: ['Went well', 'To improve', 'Action items'],
  },
  roadmap: {
    id: 'roadmap',
    name: 'Quarterly roadmap',
    description: 'Now / Next / Later planning with a canvas for mapping dependencies.',
    columns: ['Now', 'Next', 'Later', 'Parked'],
  },
};

const COLUMN_COLORS = ['#6B7280', '#1C7ED6', '#E0A100', '#7B5CD6', '#2F9E44', '#D6336C'];

/**
 * Populate an empty document from a template. All writes share one origin so
 * the template can be applied as a single transaction-like step.
 */
export function applyTemplate(doc: Y.Doc, templateId: TemplateId, opts: { createdBy?: string; origin?: unknown } = {}): void {
  const t = TEMPLATES[templateId];
  const origin = opts.origin ?? null;
  const createdBy = opts.createdBy ?? '';
  doc.transact(() => {
    getMetaMap(doc).set('template', templateId);
    getMetaMap(doc).set('createdAt', new Date().toISOString());
    const columnIds = t.columns.map((title, i) =>
      addColumn(doc, { title, color: COLUMN_COLORS[i % COLUMN_COLORS.length]! }, origin),
    );

    if (templateId === 'sprint') {
      const bug = upsertLabel(doc, { name: 'Bug', color: '#D6336C' }, origin);
      const feature = upsertLabel(doc, { name: 'Feature', color: '#0F8B8D' }, origin);
      upsertLabel(doc, { name: 'Chore', color: '#6B7280' }, origin);
      addCard(doc, { columnId: columnIds[0]!, title: 'Write the sprint goal', labels: [feature], createdBy }, origin);
      addCard(doc, { columnId: columnIds[0]!, title: 'Triage incoming bug reports', labels: [bug], createdBy }, origin);
    } else if (templateId === 'retro') {
      const notes = ['What surprised us?', 'Where did we lose time?', 'Who deserves a shout-out?'];
      notes.forEach((text, i) =>
        addShape(doc, { type: 'sticky', x: 80 + i * 220, y: 80, w: 190, h: 150, fill: STICKY_COLORS[i]!, text, createdBy }, origin),
      );
    } else if (templateId === 'roadmap') {
      upsertLabel(doc, { name: 'Platform', color: '#1C7ED6' }, origin);
      upsertLabel(doc, { name: 'Growth', color: '#2F9E44' }, origin);
      const a = addShape(doc, { type: 'rect', x: 80, y: 80, w: 200, h: 90, fill: '#B8E1FF', text: 'Foundation', createdBy }, origin);
      const b = addShape(doc, { type: 'rect', x: 400, y: 80, w: 200, h: 90, fill: '#C3F0CA', text: 'Launch', createdBy }, origin);
      addShape(doc, { type: 'arrow', start: { shapeId: a, x: 0, y: 0 }, end: { shapeId: b, x: 0, y: 0 }, createdBy }, origin);
    }
  }, origin);
}
