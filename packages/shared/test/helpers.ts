import * as Y from 'yjs';

/** Exchange missing updates in both directions (simulates reconnect). */
export function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
}

export function fork(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

export function json(doc: Y.Doc): unknown {
  return {
    columns: doc.getMap('columns').toJSON(),
    cards: doc.getMap('cards').toJSON(),
    labels: doc.getMap('labels').toJSON(),
    shapes: doc.getMap('shapes').toJSON(),
  };
}
