import { type Bounds, type ShapeData, compareRanked, getShapesMap, readShape, shapeBounds } from '@corkloom/shared';
import * as Y from 'yjs';

/**
 * Uniform-grid spatial hash over shape bounds. Lets the renderer draw only
 * shapes intersecting the viewport and lets hit-testing look at a handful of
 * candidates instead of every shape on the board.
 */
export class SpatialIndex {
  private readonly cells = new Map<string, Set<string>>();
  private readonly itemCells = new Map<string, string[]>();

  constructor(private readonly cellSize = 512) {}

  private keys(b: Bounds): string[] {
    const s = this.cellSize;
    const x0 = Math.floor(b.x / s);
    const y0 = Math.floor(b.y / s);
    const x1 = Math.floor((b.x + b.w) / s);
    const y1 = Math.floor((b.y + b.h) / s);
    const out: string[] = [];
    // Guard against absurdly large shapes flooding the grid.
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) return ['*'];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${x}:${y}`);
    return out;
  }

  set(id: string, b: Bounds): void {
    this.remove(id);
    const keys = this.keys(b);
    this.itemCells.set(id, keys);
    for (const k of keys) {
      let cell = this.cells.get(k);
      if (!cell) this.cells.set(k, (cell = new Set()));
      cell.add(id);
    }
  }

  remove(id: string): void {
    const keys = this.itemCells.get(id);
    if (!keys) return;
    for (const k of keys) {
      const cell = this.cells.get(k);
      cell?.delete(id);
      if (cell?.size === 0) this.cells.delete(k);
    }
    this.itemCells.delete(id);
  }

  query(b: Bounds): Set<string> {
    const out = new Set<string>();
    for (const k of [...this.keys(b), '*']) {
      const cell = this.cells.get(k);
      if (cell) for (const id of cell) out.add(id);
    }
    return out;
  }

  clear(): void {
    this.cells.clear();
    this.itemCells.clear();
  }
}

/**
 * Incremental, render-friendly view of the whiteboard shapes.
 *
 * Instead of re-reading every shape on each document update, it observes the
 * shapes map deeply and re-reads only the shapes a transaction touched, then
 * patches the spatial index. Z-order is re-sorted only when membership or a
 * `z` field changes, so a live drag costs O(moved shapes) per frame.
 */
export class ShapeStore {
  readonly shapes = new Map<string, ShapeData>();
  readonly index = new SpatialIndex();
  /** Arrows aren't indexed: their bounds follow the shapes they connect. */
  readonly arrows = new Set<string>();
  private order: string[] | null = null;
  private orderIndex = new Map<string, number>();
  version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly ymap: Y.Map<Y.Map<unknown>>;

  constructor(doc: Y.Doc) {
    this.ymap = getShapesMap(doc);
    this.ymap.forEach((m, id) => this.read(id, m));
    this.ymap.observeDeep(this.onChange);
  }

  private read(id: string, m: Y.Map<unknown> | undefined): void {
    if (!(m instanceof Y.Map)) {
      this.shapes.delete(id);
      this.index.remove(id);
      this.arrows.delete(id);
      return;
    }
    const shape = readShape(m);
    this.shapes.set(id, shape);
    if (shape.type === 'arrow') {
      this.arrows.add(id);
      this.index.remove(id);
    } else {
      this.arrows.delete(id);
      this.index.set(id, shapeBounds(shape));
    }
  }

  private readonly onChange = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    let reorder = false;
    const touched = new Set<string>();
    for (const e of events) {
      if (e.target === this.ymap) {
        for (const key of e.changes.keys.keys()) touched.add(key);
        reorder = true;
      } else if (e.path.length >= 1) {
        const id = String(e.path[0]);
        touched.add(id);
        if (e instanceof Y.YMapEvent && e.keysChanged.has('z')) reorder = true;
      }
    }
    for (const id of touched) this.read(id, this.ymap.get(id));
    if (reorder) this.order = null;
    this.version++;
    for (const l of this.listeners) l();
  };

  /** Shape ids bottom-to-top. */
  get ordered(): string[] {
    if (!this.order) {
      this.order = [...this.shapes.values()]
        .sort((a, b) => compareRanked({ rank: a.z, id: a.id }, { rank: b.z, id: b.id }))
        .map((s) => s.id);
      this.orderIndex = new Map(this.order.map((id, i) => [id, i]));
    }
    return this.order;
  }

  zIndexOf(id: string): number {
    void this.ordered;
    return this.orderIndex.get(id) ?? -1;
  }

  /** Ids of shapes whose bounds may intersect `b` (plus all arrows), bottom-to-top. */
  visible(b: Bounds): string[] {
    const hits = this.index.query(b);
    for (const id of this.arrows) hits.add(id);
    return this.ordered.filter((id) => hits.has(id));
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  destroy(): void {
    this.ymap.unobserveDeep(this.onChange);
    this.listeners.clear();
    this.index.clear();
  }
}
