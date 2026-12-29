import * as Y from 'yjs';
import { compareRanked, generateKeyBetween } from '../fractional.js';
import { createId } from '../id.js';
import { LOCAL_ORIGIN, type ShapeData, getShapesMap, readShape } from './schema.js';

type Origin = unknown;

/** All shapes sorted bottom-to-top by z rank. */
export function getShapes(doc: Y.Doc): ShapeData[] {
  const out: ShapeData[] = [];
  getShapesMap(doc).forEach((m) => {
    if (m instanceof Y.Map) out.push(readShape(m));
  });
  return out.sort((a, b) => compareRanked({ rank: a.z, id: a.id }, { rank: b.z, id: b.id }));
}

export type NewShape = Partial<ShapeData> & Pick<ShapeData, 'type'>;

function topZ(doc: Y.Doc): string | null {
  let max: string | null = null;
  getShapesMap(doc).forEach((m) => {
    const z = m.get('z');
    if (typeof z === 'string' && (max === null || z > max)) max = z;
  });
  return max;
}

const DEFAULTS: Omit<ShapeData, 'id' | 'type' | 'z'> = {
  x: 0,
  y: 0,
  w: 160,
  h: 100,
  fill: 'transparent',
  stroke: '#1E1B2E',
  strokeWidth: 2,
  text: '',
  fontSize: 18,
  createdBy: '',
};

function writeShape(m: Y.Map<unknown>, shape: ShapeData) {
  for (const [k, v] of Object.entries(shape)) {
    if (v !== undefined) m.set(k, v);
  }
}

export function addShape(doc: Y.Doc, input: NewShape, origin: Origin = LOCAL_ORIGIN): string {
  const id = input.id ?? createId();
  doc.transact(() => {
    const shape: ShapeData = { ...DEFAULTS, ...input, id, z: input.z ?? generateKeyBetween(topZ(doc), null) };
    const m = new Y.Map<unknown>();
    writeShape(m, shape);
    getShapesMap(doc).set(id, m);
  }, origin);
  return id;
}

/** Add several shapes in one transaction (one undo step), preserving their relative order. */
export function addShapes(doc: Y.Doc, inputs: NewShape[], origin: Origin = LOCAL_ORIGIN): string[] {
  const ids: string[] = [];
  doc.transact(() => {
    for (const s of inputs) ids.push(addShape(doc, s, origin));
  }, origin);
  return ids;
}

export type ShapePatch = Partial<Omit<ShapeData, 'id' | 'type'>>;

/** Patch many shapes in one transaction; only changed fields are written. */
export function updateShapes(doc: Y.Doc, patches: Record<string, ShapePatch>, origin: Origin = LOCAL_ORIGIN): void {
  const shapes = getShapesMap(doc);
  doc.transact(() => {
    for (const [id, patch] of Object.entries(patches)) {
      const m = shapes.get(id);
      if (!m) continue;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        const cur = m.get(k);
        if (cur === v) continue;
        m.set(k, v);
      }
    }
  }, origin);
}

/** Delete shapes and detach (or delete, if both ends die) connectors bound to them. */
export function deleteShapes(doc: Y.Doc, ids: Iterable<string>, origin: Origin = LOCAL_ORIGIN): void {
  const doomed = new Set(ids);
  const shapes = getShapesMap(doc);
  doc.transact(() => {
    for (const id of doomed) shapes.delete(id);
    shapes.forEach((m) => {
      if (m.get('type') !== 'arrow') return;
      const s = readShape(m);
      if (s.start?.shapeId && doomed.has(s.start.shapeId)) m.set('start', { ...s.start, shapeId: null });
      if (s.end?.shapeId && doomed.has(s.end.shapeId)) m.set('end', { ...s.end, shapeId: null });
    });
  }, origin);
}

export function bringToFront(doc: Y.Doc, ids: string[], origin: Origin = LOCAL_ORIGIN): void {
  const shapes = getShapesMap(doc);
  doc.transact(() => {
    let z = topZ(doc);
    const ordered = getShapes(doc).filter((s) => ids.includes(s.id));
    for (const s of ordered) {
      z = generateKeyBetween(z, null);
      shapes.get(s.id)?.set('z', z);
    }
  }, origin);
}

export function sendToBack(doc: Y.Doc, ids: string[], origin: Origin = LOCAL_ORIGIN): void {
  const shapes = getShapesMap(doc);
  doc.transact(() => {
    const all = getShapes(doc);
    let z: string | null = all[0]?.z ?? null;
    const ordered = all.filter((s) => ids.includes(s.id)).reverse();
    for (const s of ordered) {
      z = generateKeyBetween(null, z);
      shapes.get(s.id)?.set('z', z);
    }
  }, origin);
}
