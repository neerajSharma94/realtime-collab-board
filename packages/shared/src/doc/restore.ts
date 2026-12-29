import * as Y from 'yjs';
import { ROOT_KEYS } from './schema.js';

function isEqualValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function cloneValue(v: unknown): unknown {
  if (v instanceof Y.AbstractType) return v.clone();
  if (v && typeof v === 'object') return structuredClone(v);
  return v;
}

function syncText(target: Y.Text, source: Y.Text): void {
  const next = source.toString();
  if (target.toString() === next) return;
  target.delete(0, target.length);
  target.insert(0, next);
}

function syncArray(target: Y.Array<unknown>, source: Y.Array<unknown>): void {
  const same =
    target.length === source.length &&
    JSON.stringify(target.toJSON()) === JSON.stringify(source.toJSON());
  if (same) return;
  target.delete(0, target.length);
  target.insert(0, source.toArray().map(cloneValue));
}

function syncMap(target: Y.Map<unknown>, source: Y.Map<unknown>): void {
  for (const key of [...target.keys()]) {
    if (!source.has(key)) target.delete(key);
  }
  source.forEach((sv, key) => {
    const tv = target.get(key);
    if (sv instanceof Y.Map && tv instanceof Y.Map) syncMap(tv, sv);
    else if (sv instanceof Y.Text && tv instanceof Y.Text) syncText(tv, sv);
    else if (sv instanceof Y.Array && tv instanceof Y.Array) syncArray(tv, sv);
    else if (!(sv instanceof Y.AbstractType) && !(tv instanceof Y.AbstractType) && isEqualValue(sv, tv)) return;
    else target.set(key, cloneValue(sv));
  });
}

/**
 * Make `target`'s content equal to `source`'s by applying the minimal set of
 * CRDT operations (rather than replacing the document). Because the restore is
 * expressed as ordinary operations, every connected and offline peer converges
 * on it, and it can itself be undone or restored over.
 */
export function restoreDocContent(target: Y.Doc, source: Y.Doc, origin?: unknown): void {
  target.transact(() => {
    for (const key of ROOT_KEYS) {
      syncMap(target.getMap(key), source.getMap(key));
    }
  }, origin);
}

/** Load a document from a binary state update. */
export function docFromUpdate(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc;
}
