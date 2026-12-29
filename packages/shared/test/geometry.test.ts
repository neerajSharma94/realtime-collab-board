import { describe, expect, it } from 'vitest';
import {
  type ShapeData,
  boundsIntersect,
  connectorPoints,
  distanceToSegment,
  edgePoint,
  fitBounds,
  hitTest,
  mapPoint,
  resizeBounds,
  screenToWorld,
  shapeBounds,
  unionBounds,
  worldToScreen,
  zoomAt,
} from '../src/index.js';

const base: ShapeData = {
  id: 's',
  type: 'rect',
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  fill: '#fff',
  stroke: '#000',
  strokeWidth: 2,
  text: '',
  fontSize: 16,
  z: 'i',
  createdBy: '',
};

describe('camera math', () => {
  it('round-trips between screen and world space', () => {
    const cam = { x: 120, y: -40, zoom: 1.75 };
    const p = { x: 333, y: 71 };
    const back = worldToScreen(screenToWorld(p, cam), cam);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zooms around an anchor point', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    const anchor = { x: 200, y: 100 };
    const before = screenToWorld(anchor, cam);
    const next = zoomAt(cam, anchor, 2);
    const after = screenToWorld(anchor, next);
    expect(next.zoom).toBe(2);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(cam, anchor, 1000).zoom).toBe(4);
  });

  it('fits bounds in the viewport', () => {
    const cam = fitBounds({ x: 0, y: 0, w: 1000, h: 500 }, 1200, 800, 100);
    expect(cam.zoom).toBe(1);
    expect(cam.x).toBe(-100);
  });
});

describe('shape geometry', () => {
  it('computes freehand bounds from points', () => {
    const s = { ...base, type: 'draw' as const, x: 10, y: 10, points: [0, 0, 30, -5, 50, 20] };
    expect(shapeBounds(s)).toEqual({ x: 10, y: 5, w: 50, h: 25 });
  });

  it('hit-tests rect, ellipse and diamond', () => {
    expect(hitTest(base, { x: 50, y: 25 }, 0)).toBe(true);
    expect(hitTest(base, { x: 104, y: 25 }, 5)).toBe(true);
    expect(hitTest(base, { x: 120, y: 25 }, 5)).toBe(false);
    const ellipse = { ...base, type: 'ellipse' as const };
    expect(hitTest(ellipse, { x: 2, y: 2 }, 0)).toBe(false);
    expect(hitTest(ellipse, { x: 50, y: 25 }, 0)).toBe(true);
    const diamond = { ...base, type: 'diamond' as const };
    expect(hitTest(diamond, { x: 5, y: 5 }, 0)).toBe(false);
  });

  it('attaches connector endpoints to shape edges', () => {
    const a = { ...base, id: 'a', x: 0, y: 0, w: 100, h: 100 };
    const b = { ...base, id: 'b', x: 300, y: 0, w: 100, h: 100 };
    const arrow = { ...base, id: 'arr', type: 'arrow' as const, start: { shapeId: 'a', x: 0, y: 0 }, end: { shapeId: 'b', x: 0, y: 0 } };
    const [p1, p2] = connectorPoints(arrow, new Map([['a', a], ['b', b]]));
    expect(p1).toEqual({ x: 100, y: 50 });
    expect(p2).toEqual({ x: 300, y: 50 });
    expect(hitTest(arrow, { x: 200, y: 52 }, 2, new Map([['a', a], ['b', b]]))).toBe(true);
    const e = edgePoint({ ...a, type: 'ellipse' }, { x: 50, y: 1000 });
    expect(e.y).toBeCloseTo(100);
  });

  it('resizes from any handle with a minimum size', () => {
    const b = { x: 0, y: 0, w: 100, h: 100 };
    expect(resizeBounds(b, 'se', 20, 10)).toEqual({ x: 0, y: 0, w: 120, h: 110 });
    expect(resizeBounds(b, 'nw', 20, 10)).toEqual({ x: 20, y: 10, w: 80, h: 90 });
    expect(resizeBounds(b, 'w', 500, 0).w).toBe(8);
    expect(mapPoint({ x: 50, y: 50 }, b, { x: 0, y: 0, w: 200, h: 50 })).toEqual({ x: 100, y: 25 });
  });

  it('unions and intersects bounds', () => {
    expect(unionBounds([])).toBeNull();
    expect(unionBounds([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }])).toEqual({ x: 0, y: -5, w: 25, h: 15 });
    expect(boundsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 5, h: 5 })).toBe(false);
    expect(distanceToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
});
