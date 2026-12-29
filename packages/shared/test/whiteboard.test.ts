import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { addShape, addShapes, bringToFront, deleteShapes, getShapes, sendToBack, updateShapes } from '../src/index.js';
import { fork, json, sync } from './helpers.js';

describe('whiteboard document operations', () => {
  it('adds shapes on top and changes z-order', () => {
    const doc = new Y.Doc();
    const [a, b, c] = addShapes(doc, [{ type: 'rect' }, { type: 'ellipse' }, { type: 'sticky' }]);
    expect(getShapes(doc).map((s) => s.id)).toEqual([a, b, c]);
    bringToFront(doc, [a!]);
    expect(getShapes(doc).map((s) => s.id)).toEqual([b, c, a]);
    sendToBack(doc, [c!]);
    expect(getShapes(doc).map((s) => s.id)).toEqual([c, b, a]);
  });

  it('detaches connectors when their target is deleted', () => {
    const doc = new Y.Doc();
    const box = addShape(doc, { type: 'rect', x: 10, y: 10 });
    const arrow = addShape(doc, { type: 'arrow', start: { shapeId: box, x: 0, y: 0 }, end: { shapeId: null, x: 300, y: 300 } });
    deleteShapes(doc, [box]);
    const shape = getShapes(doc).find((s) => s.id === arrow)!;
    expect(shape.start?.shapeId).toBeNull();
  });

  it('concurrent move and recolour of one shape both apply', () => {
    const a = new Y.Doc();
    const id = addShape(a, { type: 'sticky', x: 0, y: 0, fill: '#fff' });
    const b = fork(a);
    updateShapes(a, { [id]: { x: 120, y: 40 } });
    updateShapes(b, { [id]: { fill: '#FFE58F', text: 'idea' } });
    sync(a, b);
    expect(getShapes(a)[0]).toMatchObject({ x: 120, y: 40, fill: '#FFE58F', text: 'idea' });
    expect(json(a)).toEqual(json(b));
  });

  it('concurrent delete wins over a concurrent edit', () => {
    const a = new Y.Doc();
    const id = addShape(a, { type: 'rect' });
    const b = fork(a);
    deleteShapes(a, [id]);
    updateShapes(b, { [id]: { x: 999 } });
    sync(a, b);
    expect(getShapes(a)).toHaveLength(0);
    expect(getShapes(b)).toHaveLength(0);
  });
});
