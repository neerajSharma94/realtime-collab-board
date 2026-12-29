import type { ConnectorEnd, ShapeData } from './doc/schema.js';

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Camera {
  /** World coordinate shown at the viewport's top-left corner. */
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function screenToWorld(p: Point, cam: Camera): Point {
  return { x: p.x / cam.zoom + cam.x, y: p.y / cam.zoom + cam.y };
}

export function worldToScreen(p: Point, cam: Camera): Point {
  return { x: (p.x - cam.x) * cam.zoom, y: (p.y - cam.y) * cam.zoom };
}

/** Zoom by `factor` keeping the world point under screen point `anchor` fixed. */
export function zoomAt(cam: Camera, anchor: Point, factor: number): Camera {
  const zoom = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const world = screenToWorld(anchor, cam);
  return { zoom, x: world.x - anchor.x / zoom, y: world.y - anchor.y / zoom };
}

/** Camera that fits `b` inside a viewport of size (vw, vh) with padding. */
export function fitBounds(b: Bounds, vw: number, vh: number, padding = 64): Camera {
  const zoom = clamp(Math.min((vw - padding * 2) / Math.max(b.w, 1), (vh - padding * 2) / Math.max(b.h, 1)), MIN_ZOOM, 1.5);
  return { zoom, x: b.x + b.w / 2 - vw / 2 / zoom, y: b.y + b.h / 2 - vh / 2 / zoom };
}

export function normalizeRect(a: Point, b: Point): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export function boundsContain(outer: Bounds, inner: Bounds): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function unionBounds(list: Bounds[]): Bounds | null {
  if (list.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const b of list) {
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function expandBounds(b: Bounds, by: number): Bounds {
  return { x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 };
}

export function center(b: Bounds): Point {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/**
 * Point where the ray from the shape's centre towards `toward` leaves the
 * shape's outline (rect/ellipse/diamond approximation). Used to attach
 * connector arrowheads to shape edges.
 */
export function edgePoint(shape: ShapeData, toward: Point): Point {
  const c = center(shape);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const hw = shape.w / 2;
  const hh = shape.h / 2;
  let t: number;
  if (shape.type === 'ellipse') {
    t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  } else if (shape.type === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    t = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Resolve a connector's endpoints, following attached shapes. */
export function connectorPoints(shape: ShapeData, byId: ReadonlyMap<string, ShapeData>): [Point, Point] {
  const resolveAnchor = (end: ConnectorEnd | undefined): Point => {
    if (!end) return { x: shape.x, y: shape.y };
    const target = end.shapeId ? byId.get(end.shapeId) : undefined;
    return target ? center(target) : { x: end.x, y: end.y };
  };
  const a = resolveAnchor(shape.start);
  const b = resolveAnchor(shape.end);
  const startTarget = shape.start?.shapeId ? byId.get(shape.start.shapeId) : undefined;
  const endTarget = shape.end?.shapeId ? byId.get(shape.end.shapeId) : undefined;
  return [startTarget ? edgePoint(startTarget, b) : a, endTarget ? edgePoint(endTarget, a) : b];
}

export function shapeBounds(shape: ShapeData, byId?: ReadonlyMap<string, ShapeData>): Bounds {
  if (shape.type === 'arrow') {
    const [a, b] = connectorPoints(shape, byId ?? new Map());
    return normalizeRect(a, b);
  }
  if (shape.type === 'draw' && shape.points && shape.points.length >= 2) {
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (let i = 0; i + 1 < shape.points.length; i += 2) {
      const px = shape.points[i]!;
      const py = shape.points[i + 1]!;
      x1 = Math.min(x1, px);
      y1 = Math.min(y1, py);
      x2 = Math.max(x2, px);
      y2 = Math.max(y2, py);
    }
    return { x: shape.x + x1, y: shape.y + y1, w: x2 - x1, h: y2 - y1 };
  }
  return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Hit-test a world point against a shape with a tolerance in world units. */
export function hitTest(shape: ShapeData, p: Point, tolerance: number, byId?: ReadonlyMap<string, ShapeData>): boolean {
  switch (shape.type) {
    case 'arrow': {
      const [a, b] = connectorPoints(shape, byId ?? new Map());
      return distanceToSegment(p, a, b) <= tolerance + shape.strokeWidth;
    }
    case 'draw': {
      const pts = shape.points ?? [];
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const a = { x: shape.x + pts[i]!, y: shape.y + pts[i + 1]! };
        const b = { x: shape.x + pts[i + 2]!, y: shape.y + pts[i + 3]! };
        if (distanceToSegment(p, a, b) <= tolerance + shape.strokeWidth) return true;
      }
      return pts.length === 2 && Math.hypot(p.x - shape.x - pts[0]!, p.y - shape.y - pts[1]!) <= tolerance + shape.strokeWidth;
    }
    case 'ellipse': {
      const c = center(shape);
      const rx = shape.w / 2 + tolerance;
      const ry = shape.h / 2 + tolerance;
      return ((p.x - c.x) ** 2) / (rx * rx) + ((p.y - c.y) ** 2) / (ry * ry) <= 1;
    }
    case 'diamond': {
      const c = center(shape);
      return Math.abs(p.x - c.x) / (shape.w / 2 + tolerance) + Math.abs(p.y - c.y) / (shape.h / 2 + tolerance) <= 1;
    }
    default: {
      const b = expandBounds(shapeBounds(shape), tolerance);
      return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    }
  }
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function handlePosition(b: Bounds, h: HandleId): Point {
  const xs = { w: b.x, c: b.x + b.w / 2, e: b.x + b.w };
  const ys = { n: b.y, c: b.y + b.h / 2, s: b.y + b.h };
  const x = h.includes('w') ? xs.w : h.includes('e') ? xs.e : xs.c;
  const y = h.includes('n') ? ys.n : h.includes('s') ? ys.s : ys.c;
  return { x, y };
}

/** New bounds after dragging handle `h` of `b` by (dx, dy). */
export function resizeBounds(b: Bounds, h: HandleId, dx: number, dy: number, minSize = 8): Bounds {
  let { x, y, w, h: hh } = b;
  if (h.includes('w')) {
    const nw = Math.max(minSize, w - dx);
    x += w - nw;
    w = nw;
  }
  if (h.includes('e')) w = Math.max(minSize, w + dx);
  if (h.includes('n')) {
    const nh = Math.max(minSize, hh - dy);
    y += hh - nh;
    hh = nh;
  }
  if (h.includes('s')) hh = Math.max(minSize, hh + dy);
  return { x, y, w, h: hh };
}

/** Map a point inside `from` to the corresponding point inside `to` (group resize). */
export function mapPoint(p: Point, from: Bounds, to: Bounds): Point {
  const sx = from.w === 0 ? 1 : to.w / from.w;
  const sy = from.h === 0 ? 1 : to.h / from.h;
  return { x: to.x + (p.x - from.x) * sx, y: to.y + (p.y - from.y) * sy };
}
