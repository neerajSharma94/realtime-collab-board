import {
  type Bounds,
  type Camera,
  type ConnectorEnd,
  HANDLES,
  type HandleId,
  type Point,
  type ShapeData,
  type ShapePatch,
  STICKY_COLORS,
  addShape,
  addShapes,
  boundsIntersect,
  bringToFront,
  connectorPoints,
  createId,
  deleteShapes,
  expandBounds,
  fitBounds,
  handlePosition,
  hitTest,
  mapPoint,
  normalizeRect,
  resizeBounds,
  screenToWorld,
  sendToBack,
  shapeBounds,
  unionBounds,
  updateShapes,
  worldToScreen,
  zoomAt,
} from '@corkloom/shared';
import { Maximize, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { IconButton } from '../../components/ui/IconButton';
import { useBoard, useRemotePeers } from '../../lib/collab/hooks';
import { Minimap } from './Minimap';
import { StylePanel } from './StylePanel';
import { Toolbar } from './Toolbar';
import { FONT_FAMILY, SELECTION_COLOR, drawGrid, drawLabelTag, drawShape, outlineBounds, outlineShape, setWorldTransform } from './render';
import { ShapeStore } from './store';
import { DEFAULT_SIZE, TOOLS, type Tool } from './tools';

type Gesture =
  | { kind: 'pan'; start: Point; cam: Camera }
  | { kind: 'move'; start: Point; origin: Map<string, ShapeData>; moved: boolean }
  | { kind: 'resize'; handle: HandleId; start: Point; bounds: Bounds; origin: Map<string, ShapeData> }
  | { kind: 'marquee'; start: Point; current: Point; additive: boolean; base: Set<string> }
  | { kind: 'create'; id: string; start: Point; tool: Tool; moved: boolean }
  | { kind: 'draw'; id: string; origin: Point; points: number[]; lastFlush: number }
  | { kind: 'arrow'; id: string; start: Point }
  | { kind: 'arrow-end'; id: string; which: 'start' | 'end' }
  | { kind: 'erase' };

const HANDLE_PX = 8;
const isTyping = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function WhiteboardView({ active }: { active: boolean }) {
  const { session } = useBoard();
  const [store, setStore] = useState<ShapeStore | null>(null);
  // Created in an effect (not useMemo) so StrictMode's mount/unmount/mount
  // cycle can't leave us holding a destroyed store.
  useEffect(() => {
    const s = new ShapeStore(session.doc);
    setStore(s);
    return () => s.destroy();
  }, [session.doc]);
  return store ? <WhiteboardCanvas store={store} active={active} /> : null;
}

/**
 * Fit every shape into the viewport. Padding scales with the viewport so
 * phones aren't left with a postage stamp, and the box avoids the overlaid
 * toolbars and minimap.
 */
function fitContent(store: ShapeStore, w: number, h: number): Camera | null {
  if (w <= 0 || h <= 0) return null;
  const b = unionBounds([...store.shapes.values()].map((s) => shapeBounds(s, store.shapes)));
  if (!b) return null;
  const pad = Math.round(Math.min(96, Math.max(20, Math.min(w, h) * 0.07)));
  // Chrome that covers the canvas: tool dock (left), minimap (bottom right),
  // or the bottom toolbar on phones.
  const inset = w >= 640 ? { left: 64, right: 120, bottom: 70 } : { left: 0, right: 0, bottom: 72 };
  const c = fitBounds(b, w - inset.left - inset.right, h - inset.bottom, pad);
  return { ...c, x: c.x - inset.left / c.zoom };
}

function WhiteboardCanvas({ store, active }: { store: ShapeStore; active: boolean }) {
  const { session, canEdit, me, following, setFollowing, boardId } = useBoard();
  const doc = session.doc;
  const storeVersion = useSyncExternalStore(
    useCallback((cb) => store.subscribe(cb), [store]),
    () => store.version,
  );
  const peers = useRemotePeers(session.awareness);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 0, h: 0 });
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const camKey = `corkloom:cam:${boardId}`;
  const cam = useRef<Camera>({ x: -80, y: -60, zoom: 1 });
  const [camera, setCameraState] = useState<Camera>(cam.current);
  const [tool, setToolState] = useState<Tool>('select');
  const toolRef = useRef<Tool>('select');
  const [selection, setSelectionState] = useState<Set<string>>(new Set());
  const selRef = useRef<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingRef = useRef<string | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const spaceDown = useRef(false);
  const hoverTarget = useRef<string | null>(null);
  const clipboard = useRef<ShapeData[]>([]);
  const frame = useRef<number | null>(null);
  const stats = useRef({ visible: 0, ms: 0 });
  const peersRef = useRef(peers);
  peersRef.current = peers;
  const followingRef = useRef(following);
  followingRef.current = following;

  const setTool = useCallback((t: Tool) => {
    toolRef.current = t;
    setToolState(t);
  }, []);
  const setSelection = useCallback(
    (next: Set<string>) => {
      selRef.current = next;
      setSelectionState(next);
      session.setPresence({ selection: [...next] });
    },
    [session],
  );
  editingRef.current = editingId;

  // ------------------------------------------------------------- rendering

  const render = useCallback(() => {
    frame.current = null;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const t0 = performance.now();
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size.current;
    const c = cam.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#FBF8F3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawGrid(ctx, c, w, h, dpr);
    setWorldTransform(ctx, c, dpr);

    const view = expandBounds({ x: c.x, y: c.y, w: w / c.zoom, h: h / c.zoom }, 64 / c.zoom);
    const byId = store.shapes;
    const ids = store.visible(view);
    const lowDetail = c.zoom < 0.22 || ids.length > 2500;
    let drawn = 0;
    for (const id of ids) {
      const s = byId.get(id);
      if (!s) continue;
      if (s.type === 'arrow' && !boundsIntersect(shapeBounds(s, byId), view)) continue;
      drawShape(ctx, s, { zoom: c.zoom, byId, editingId: editingRef.current, lowDetail });
      drawn++;
    }

    // Collaborators' selections.
    for (const p of peersRef.current) {
      if (p.state.view !== 'whiteboard' || !p.state.selection?.length) continue;
      const shapes = p.state.selection.map((id) => byId.get(id)).filter((s): s is ShapeData => !!s);
      for (const s of shapes) outlineShape(ctx, s, c.zoom, p.state.user.color, byId);
      const b = unionBounds(shapes.filter((s) => s.type !== 'arrow').map((s) => shapeBounds(s)));
      if (b) drawLabelTag(ctx, p.state.user.name.split(' ')[0]!, b.x - 4 / c.zoom, b.y - 4 / c.zoom, p.state.user.color, c.zoom);
    }

    // Arrow binding target hint.
    if (hoverTarget.current) {
      const s = byId.get(hoverTarget.current);
      if (s) outlineBounds(ctx, shapeBounds(s), c.zoom, '#0F8B8D', 6, [5, 4]);
    }

    // Local selection + handles.
    const selected = [...selRef.current].map((id) => byId.get(id)).filter((s): s is ShapeData => !!s);
    for (const s of selected) outlineShape(ctx, s, c.zoom, SELECTION_COLOR, byId);
    const g = gesture.current;
    if (canEdit && selected.length && !(g && (g.kind === 'move' || g.kind === 'marquee'))) {
      const boxes = selected.filter((s) => s.type !== 'arrow').map((s) => shapeBounds(s));
      const group = unionBounds(boxes);
      ctx.save();
      const hs = HANDLE_PX / c.zoom;
      ctx.lineWidth = 1.5 / c.zoom;
      ctx.strokeStyle = SELECTION_COLOR;
      ctx.fillStyle = '#fff';
      if (group && (boxes.length > 1 || selected.length > 1)) outlineBounds(ctx, group, c.zoom, SELECTION_COLOR, 8, [4, 3]);
      if (group) {
        const pad = (boxes.length > 1 ? 8 : 3) / c.zoom;
        const padded = expandBounds(group, pad);
        for (const hId of HANDLES) {
          const hp = handlePosition(padded, hId);
          ctx.beginPath();
          ctx.rect(hp.x - hs / 2, hp.y - hs / 2, hs, hs);
          ctx.fill();
          ctx.stroke();
        }
      } else if (selected.length === 1 && selected[0]!.type === 'arrow') {
        const [a, b] = connectorPoints(selected[0]!, byId);
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, hs / 1.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (g?.kind === 'marquee') {
      const r = normalizeRect(g.start, g.current);
      ctx.save();
      ctx.fillStyle = 'rgba(232, 98, 44, 0.07)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.restore();
      outlineBounds(ctx, r, c.zoom, SELECTION_COLOR, 0);
    }

    stats.current = { visible: drawn, ms: performance.now() - t0 };
    canvas.dataset.visible = String(drawn);
    canvas.dataset.shapes = String(store.shapes.size);
    canvas.dataset.frameMs = stats.current.ms.toFixed(2);
  }, [store, canEdit]);

  const requestRender = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(render);
  }, [render]);

  useEffect(() => {
    requestRender();
  }, [storeVersion, peers, selection, editingId, requestRender]);

  // ------------------------------------------------------------- camera

  const broadcastCamera = useRef(0);
  const setCamera = useCallback(
    (next: Camera, opts: { fromFollow?: boolean } = {}) => {
      cam.current = next;
      setCameraState(next);
      requestRender();
      if (!opts.fromFollow && followingRef.current !== null) setFollowing(null);
      const now = performance.now();
      if (now - broadcastCamera.current > 80) {
        broadcastCamera.current = now;
        session.setPresence({ camera: { ...next, w: size.current.w, h: size.current.h } });
      }
    },
    [requestRender, session, setFollowing],
  );

  // Restore the camera for this board, or fit the content on first visit.
  const initialised = useRef(false);
  // First visit before the doc has loaded: fit once the shapes arrive.
  const pendingFit = useRef(false);
  useEffect(() => {
    if (!pendingFit.current || store.shapes.size === 0) return;
    const fitted = fitContent(store, size.current.w, size.current.h);
    if (fitted) {
      pendingFit.current = false;
      setCamera(fitted);
    }
  }, [storeVersion, store, setCamera]);
  useLayoutEffect(() => {
    const el = containerRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: rect.width, h: rect.height };
      setViewport({ w: rect.width, h: rect.height });
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      if (!initialised.current && rect.width > 0) {
        initialised.current = true;
        const saved = localStorage.getItem(camKey);
        if (saved) cam.current = JSON.parse(saved) as Camera;
        else {
          const fitted = fitContent(store, rect.width, rect.height);
          if (fitted) cam.current = fitted;
          else pendingFit.current = true;
        }
        setCameraState(cam.current);
      }
      render();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [render, camKey, store]);

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(camKey, JSON.stringify(camera)), 400);
    return () => clearTimeout(t);
  }, [camera, camKey]);

  // Follow mode: mirror the leader's viewport centre and zoom.
  useEffect(() => {
    if (following === null) return;
    const leader = peers.find((p) => p.clientId === following)?.state;
    if (!leader?.camera || leader.view !== 'whiteboard') return;
    const lc = leader.camera;
    const cx = lc.x + lc.w / 2 / lc.zoom;
    const cy = lc.y + lc.h / 2 / lc.zoom;
    const { w, h } = size.current;
    setCamera({ zoom: lc.zoom, x: cx - w / 2 / lc.zoom, y: cy - h / 2 / lc.zoom }, { fromFollow: true });
  }, [peers, following, setCamera]);

  useEffect(() => {
    if (active) session.setPresence({ camera: { ...cam.current, w: size.current.w, h: size.current.h } });
  }, [active, session]);

  const zoomBy = (factor: number) => setCamera(zoomAt(cam.current, { x: size.current.w / 2, y: size.current.h / 2 }, factor));
  const fit = useCallback(() => {
    setCamera(fitContent(store, size.current.w, size.current.h) ?? { x: -size.current.w / 2, y: -size.current.h / 2, zoom: 1 });
  }, [setCamera, store]);

  // ------------------------------------------------------------- helpers

  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return screenToWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top }, cam.current);
  };

  const hitAt = useCallback(
    (p: Point, exclude?: (s: ShapeData) => boolean): ShapeData | null => {
      const tol = 6 / cam.current.zoom;
      const candidates = store.index.query({ x: p.x - tol, y: p.y - tol, w: tol * 2, h: tol * 2 });
      for (const id of store.arrows) candidates.add(id);
      let best: ShapeData | null = null;
      let bestZ = -1;
      for (const id of candidates) {
        const s = store.shapes.get(id);
        if (!s || exclude?.(s)) continue;
        const z = store.zIndexOf(id);
        if (z > bestZ && hitTest(s, p, tol, store.shapes)) {
          best = s;
          bestZ = z;
        }
      }
      return best;
    },
    [store],
  );

  const selectedShapes = useMemo(
    () => [...selection].map((id) => store.shapes.get(id)).filter((s): s is ShapeData => !!s),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, storeVersion, store],
  );

  const handleAt = (p: Point): HandleId | 'arrow-start' | 'arrow-end' | null => {
    if (!canEdit) return null;
    const sel = [...selRef.current].map((id) => store.shapes.get(id)).filter((s): s is ShapeData => !!s);
    if (!sel.length) return null;
    const tol = (HANDLE_PX + 4) / cam.current.zoom;
    const boxes = sel.filter((s) => s.type !== 'arrow').map((s) => shapeBounds(s));
    const group = unionBounds(boxes);
    if (group) {
      const padded = expandBounds(group, (boxes.length > 1 ? 8 : 3) / cam.current.zoom);
      for (const h of HANDLES) {
        const hp = handlePosition(padded, h);
        if (Math.abs(hp.x - p.x) <= tol / 2 && Math.abs(hp.y - p.y) <= tol / 2) return h;
      }
    } else if (sel.length === 1 && sel[0]!.type === 'arrow') {
      const [a, b] = connectorPoints(sel[0]!, store.shapes);
      if (Math.hypot(a.x - p.x, a.y - p.y) <= tol) return 'arrow-start';
      if (Math.hypot(b.x - p.x, b.y - p.y) <= tol) return 'arrow-end';
    }
    return null;
  };

  const beginUndoGroup = () => {
    session.undo.stopCapturing();
    session.undo.captureTimeout = 1e9;
  };
  const endUndoGroup = () => {
    session.undo.captureTimeout = 400;
    session.undo.stopCapturing();
  };

  const startEditing = useCallback(
    (id: string) => {
      setSelection(new Set([id]));
      setEditingId(id);
    },
    [setSelection],
  );

  // ------------------------------------------------------------- pointer

  const lastCursor = useRef(0);
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editingRef.current) {
      setEditingId(null);
      return;
    }
    const p = toWorld(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = toolRef.current;
    if (e.button === 1 || t === 'hand' || spaceDown.current) {
      gesture.current = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, cam: cam.current };
      return;
    }
    if (e.button !== 0) return;

    if (!canEdit || t === 'select') {
      const handle = handleAt(p);
      if (handle === 'arrow-start' || handle === 'arrow-end') {
        beginUndoGroup();
        gesture.current = { kind: 'arrow-end', id: [...selRef.current][0]!, which: handle === 'arrow-start' ? 'start' : 'end' };
        return;
      }
      if (handle) {
        beginUndoGroup();
        const origin = new Map([...selRef.current].map((id) => [id, store.shapes.get(id)!]).filter(([, s]) => !!s) as [string, ShapeData][]);
        const group = unionBounds([...origin.values()].filter((s) => s.type !== 'arrow').map((s) => shapeBounds(s)))!;
        gesture.current = { kind: 'resize', handle, start: p, bounds: group, origin };
        return;
      }
      const hit = hitAt(p);
      if (hit) {
        let next = selRef.current;
        if (e.shiftKey) {
          next = new Set(next);
          if (next.has(hit.id)) next.delete(hit.id);
          else next.add(hit.id);
        } else if (!next.has(hit.id)) next = new Set([hit.id]);
        setSelection(next);
        if (canEdit) {
          beginUndoGroup();
          const origin = new Map([...next].map((id) => [id, store.shapes.get(id)!]).filter(([, s]) => !!s) as [string, ShapeData][]);
          gesture.current = { kind: 'move', start: p, origin, moved: false };
        }
        return;
      }
      gesture.current = { kind: 'marquee', start: p, current: p, additive: e.shiftKey, base: e.shiftKey ? new Set(selRef.current) : new Set() };
      if (!e.shiftKey) setSelection(new Set());
      return;
    }

    beginUndoGroup();
    const base = { createdBy: me.id };
    if (t === 'sticky' || t === 'rect' || t === 'ellipse' || t === 'diamond' || t === 'text') {
      const d = DEFAULT_SIZE[t]!;
      const id = addShape(doc, {
        ...base,
        type: t,
        x: p.x - (t === 'text' ? 0 : d.w / 2),
        y: p.y - (t === 'text' ? d.h / 2 : d.h / 2),
        w: d.w,
        h: d.h,
        fill: t === 'sticky' ? STICKY_COLORS[Math.floor(Math.random() * STICKY_COLORS.length)]! : t === 'text' ? 'transparent' : '#FFFDF9',
        stroke: '#221E2F',
        fontSize: t === 'text' ? 24 : t === 'sticky' ? 17 : 16,
        strokeWidth: t === 'text' ? 0 : 2,
      });
      gesture.current = { kind: 'create', id, start: p, tool: t, moved: false };
      setSelection(new Set([id]));
    } else if (t === 'draw') {
      const id = addShape(doc, { ...base, type: 'draw', x: p.x, y: p.y, w: 0, h: 0, points: [0, 0], stroke: '#221E2F', strokeWidth: 3 });
      gesture.current = { kind: 'draw', id, origin: p, points: [0, 0], lastFlush: performance.now() };
    } else if (t === 'arrow') {
      const target = hitAt(p, (s) => s.type === 'arrow' || s.type === 'draw');
      const start: ConnectorEnd = { shapeId: target?.id ?? null, x: p.x, y: p.y };
      const id = addShape(doc, { ...base, type: 'arrow', start, end: { shapeId: null, x: p.x, y: p.y }, stroke: '#221E2F', strokeWidth: 2 });
      gesture.current = { kind: 'arrow', id, start: p };
    } else if (t === 'eraser') {
      gesture.current = { kind: 'erase' };
      const hit = hitAt(p);
      if (hit) deleteShapes(doc, [hit.id]);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e);
    const now = performance.now();
    if (now - lastCursor.current > 40) {
      lastCursor.current = now;
      session.setPresence({ cursor: p });
    }
    const g = gesture.current;
    if (!g) {
      // Cursor feedback.
      const canvas = e.currentTarget;
      const t = toolRef.current;
      if (spaceDown.current || t === 'hand') canvas.style.cursor = 'grab';
      else if (t !== 'select') canvas.style.cursor = t === 'eraser' ? 'cell' : 'crosshair';
      else {
        const h = handleAt(p);
        canvas.style.cursor = h
          ? h.startsWith('arrow')
            ? 'move'
            : ({ n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' } as const)[h as HandleId]
          : hitAt(p)
            ? canEdit
              ? 'move'
              : 'pointer'
            : 'default';
      }
      return;
    }
    switch (g.kind) {
      case 'pan': {
        const dx = (e.clientX - g.start.x) / cam.current.zoom;
        const dy = (e.clientY - g.start.y) / cam.current.zoom;
        setCamera({ ...g.cam, x: g.cam.x - dx, y: g.cam.y - dy });
        e.currentTarget.style.cursor = 'grabbing';
        return;
      }
      case 'move': {
        const dx = p.x - g.start.x;
        const dy = p.y - g.start.y;
        if (!g.moved && Math.hypot(dx, dy) * cam.current.zoom < 3) return;
        g.moved = true;
        const patches: Record<string, ShapePatch> = {};
        for (const [id, s] of g.origin) {
          if (s.type === 'arrow') {
            const patch: ShapePatch = {};
            if (s.start && !s.start.shapeId) patch.start = { ...s.start, x: s.start.x + dx, y: s.start.y + dy };
            if (s.end && !s.end.shapeId) patch.end = { ...s.end, x: s.end.x + dx, y: s.end.y + dy };
            patches[id] = patch;
          } else patches[id] = { x: Math.round(s.x + dx), y: Math.round(s.y + dy) };
        }
        updateShapes(doc, patches);
        return;
      }
      case 'resize': {
        const next = resizeBounds(g.bounds, g.handle, p.x - g.start.x, p.y - g.start.y, 16);
        const patches: Record<string, ShapePatch> = {};
        for (const [id, s] of g.origin) {
          if (s.type === 'arrow') {
            const patch: ShapePatch = {};
            if (s.start && !s.start.shapeId) patch.start = { ...s.start, ...mapPoint(s.start, g.bounds, next) };
            if (s.end && !s.end.shapeId) patch.end = { ...s.end, ...mapPoint(s.end, g.bounds, next) };
            patches[id] = patch;
          } else if (s.type === 'draw' && s.points) {
            const b = shapeBounds(s);
            const tl = mapPoint(b, g.bounds, next);
            const pts: number[] = [];
            for (let i = 0; i + 1 < s.points.length; i += 2) {
              const wp = mapPoint({ x: s.x + s.points[i]!, y: s.y + s.points[i + 1]! }, g.bounds, next);
              pts.push(wp.x - tl.x, wp.y - tl.y);
            }
            patches[id] = { x: tl.x, y: tl.y, points: pts };
          } else {
            const tl = mapPoint(s, g.bounds, next);
            const br = mapPoint({ x: s.x + s.w, y: s.y + s.h }, g.bounds, next);
            patches[id] = { x: Math.round(tl.x), y: Math.round(tl.y), w: Math.max(16, Math.round(br.x - tl.x)), h: Math.max(16, Math.round(br.y - tl.y)) };
          }
        }
        updateShapes(doc, patches);
        return;
      }
      case 'marquee': {
        g.current = p;
        const r = normalizeRect(g.start, p);
        const hits = new Set(g.base);
        for (const id of store.index.query(r)) {
          const s = store.shapes.get(id);
          if (s && boundsIntersect(shapeBounds(s), r)) hits.add(id);
        }
        for (const id of store.arrows) {
          const s = store.shapes.get(id);
          if (s && boundsIntersect(shapeBounds(s, store.shapes), r)) hits.add(id);
        }
        setSelection(hits);
        requestRender();
        return;
      }
      case 'create': {
        if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) * cam.current.zoom < 6) return;
        g.moved = true;
        const r = normalizeRect(g.start, p);
        updateShapes(doc, { [g.id]: { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(24, Math.round(r.w)), h: Math.max(24, Math.round(r.h)) } });
        return;
      }
      case 'draw': {
        g.points.push(Math.round((p.x - g.origin.x) * 10) / 10, Math.round((p.y - g.origin.y) * 10) / 10);
        // Stream the stroke to collaborators ~12 times a second.
        if (now - g.lastFlush > 80) {
          g.lastFlush = now;
          updateShapes(doc, { [g.id]: { points: [...g.points] } });
        }
        return;
      }
      case 'arrow':
      case 'arrow-end': {
        const arrow = store.shapes.get(g.id);
        const otherId = g.kind === 'arrow-end' ? (g.which === 'start' ? arrow?.end?.shapeId : arrow?.start?.shapeId) : arrow?.start?.shapeId;
        const target = hitAt(p, (s) => s.type === 'arrow' || s.type === 'draw' || s.id === otherId);
        hoverTarget.current = target?.id ?? null;
        const end: ConnectorEnd = { shapeId: target?.id ?? null, x: p.x, y: p.y };
        updateShapes(doc, { [g.id]: g.kind === 'arrow-end' && g.which === 'start' ? { start: end } : { end } });
        requestRender();
        return;
      }
      case 'erase': {
        const hit = hitAt(p);
        if (hit) deleteShapes(doc, [hit.id]);
        return;
      }
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    hoverTarget.current = null;
    if (!g) return;
    if (g.kind !== 'pan' && g.kind !== 'marquee') endUndoGroup();
    if (g.kind === 'create') {
      setTool('select');
      if (g.tool === 'sticky' || g.tool === 'text') startEditing(g.id);
    } else if (g.kind === 'draw') {
      updateShapes(doc, { [g.id]: { points: g.points } });
      endUndoGroup();
    } else if (g.kind === 'arrow') {
      const a = store.shapes.get(g.id);
      if (a) {
        const [p1, p2] = connectorPoints(a, store.shapes);
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 12 && !a.end?.shapeId) deleteShapes(doc, [g.id]);
        else setSelection(new Set([g.id]));
      }
      setTool('select');
    }
    requestRender();
  };

  // Wheel: pan with trackpad/mouse wheel, zoom with ctrl/cmd (and pinch).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        setCamera(zoomAt(cam.current, { x: e.clientX - rect.left, y: e.clientY - rect.top }, factor));
      } else {
        const c = cam.current;
        setCamera({ ...c, x: c.x + e.deltaX / c.zoom, y: c.y + e.deltaY / c.zoom });
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [setCamera]);

  // ------------------------------------------------------------- commands

  const deleteSelection = useCallback(() => {
    if (!selRef.current.size) return;
    deleteShapes(doc, selRef.current);
    setSelection(new Set());
  }, [doc, setSelection]);

  const paste = useCallback(
    (shapes: ShapeData[], offset: number) => {
      if (!shapes.length) return;
      const idMap = new Map(shapes.map((s) => [s.id, createId()]));
      const clones = shapes.map((s) => {
        const c: ShapeData = { ...s, id: idMap.get(s.id)!, x: s.x + offset, y: s.y + offset, createdBy: me.id };
        delete (c as Partial<ShapeData>).z;
        const remap = (end?: ConnectorEnd) => end && (end.shapeId && idMap.has(end.shapeId) ? { ...end, shapeId: idMap.get(end.shapeId)! } : { shapeId: null, x: end.x + offset, y: end.y + offset });
        if (s.type === 'arrow') {
          c.start = remap(s.start);
          c.end = remap(s.end);
        }
        return c;
      });
      const ids = addShapes(doc, clones);
      setSelection(new Set(ids));
    },
    [doc, me.id, setSelection],
  );

  const duplicate = useCallback(() => paste(selectedShapes, 24), [paste, selectedShapes]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || editingRef.current) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === ' ' && !spaceDown.current) {
        spaceDown.current = true;
        if (canvasRef.current) canvasRef.current.style.cursor = 'grab';
        e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelection(new Set(store.shapes.keys()));
        return;
      }
      if (e.key === 'Escape') {
        setSelection(new Set());
        setTool('select');
        return;
      }
      if (e.shiftKey && e.key === '!') return fit();
      if (!mod && (e.key === '=' || e.key === '+')) return zoomBy(1.2);
      if (!mod && e.key === '-') return zoomBy(1 / 1.2);
      if (!mod && e.key === '0') return setCamera({ ...cam.current, zoom: 1 });
      if (!canEdit) {
        if (e.key.toLowerCase() === 'v') setTool('select');
        if (e.key.toLowerCase() === 'h') setTool('hand');
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current.size) {
        e.preventDefault();
        deleteSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicate();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        clipboard.current = [...selRef.current].map((id) => store.shapes.get(id)).filter((s): s is ShapeData => !!s);
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        paste(clipboard.current, 32);
        return;
      }
      if (e.key === ']') return bringToFront(doc, [...selRef.current]);
      if (e.key === '[') return sendToBack(doc, [...selRef.current]);
      if (e.key === 'Enter' && selRef.current.size === 1) {
        const s = store.shapes.get([...selRef.current][0]!);
        if (s && s.type !== 'arrow' && s.type !== 'draw') {
          e.preventDefault();
          startEditing(s.id);
        }
        return;
      }
      if (e.key.startsWith('Arrow') && selRef.current.size) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const patches: Record<string, ShapePatch> = {};
        for (const id of selRef.current) {
          const s = store.shapes.get(id);
          if (s && s.type !== 'arrow') patches[id] = { x: s.x + dx, y: s.y + dy };
        }
        updateShapes(doc, patches);
        return;
      }
      if (!mod && !e.altKey) {
        const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (t) setTool(t.id);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        spaceDown.current = false;
        if (canvasRef.current) canvasRef.current.style.cursor = 'default';
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, canEdit, store, doc, deleteSelection, duplicate, paste, fit, setTool, setSelection, startEditing]);

  // Drop selection entries for shapes deleted remotely.
  useEffect(() => {
    const live = [...selRef.current].filter((id) => store.shapes.has(id));
    if (live.length !== selRef.current.size) setSelection(new Set(live));
    if (editingId && !store.shapes.has(editingId)) setEditingId(null);
  }, [storeVersion, store, setSelection, editingId]);

  useEffect(() => {
    if (!active) session.setPresence({ cursor: null });
  }, [active, session]);

  const leader = following !== null ? peers.find((p) => p.clientId === following) : undefined;
  const editing = editingId ? store.shapes.get(editingId) : undefined;
  const isEmpty = store.shapes.size === 0;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-canvas" data-testid="whiteboard">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 touch-none select-none"
        aria-label="Whiteboard canvas"
        role="img"
        data-testid="whiteboard-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => session.setPresence({ cursor: null })}
        onDoubleClick={(e) => {
          if (!canEdit) return;
          const p = toWorld(e);
          const hit = hitAt(p);
          if (hit && hit.type !== 'arrow' && hit.type !== 'draw') startEditing(hit.id);
          else if (!hit) {
            const id = addShape(doc, { type: 'text', x: p.x, y: p.y - 20, w: 260, h: 40, fill: 'transparent', stroke: '#221E2F', strokeWidth: 0, fontSize: 24, createdBy: me.id });
            startEditing(id);
          }
        }}
      />
      <RemoteCursors peers={peers} camera={camera} />
      {editing && <TextEditor shape={editing} camera={camera} onDone={() => setEditingId(null)} />}
      <Toolbar tool={tool} onTool={setTool} canEdit={canEdit} />
      {canEdit && selectedShapes.length > 0 && !editing && (
        <StylePanel
          shapes={selectedShapes}
          onPatch={(patch) => updateShapes(doc, Object.fromEntries(selectedShapes.map((s) => [s.id, patch])))}
          onDelete={deleteSelection}
          onDuplicate={duplicate}
          onFront={() => bringToFront(doc, [...selection])}
          onBack={() => sendToBack(doc, [...selection])}
        />
      )}
      {isEmpty && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="rounded-2xl border border-dashed border-line-strong bg-paper/80 px-6 py-5 text-center backdrop-blur">
            <p className="font-display text-base font-semibold">An empty canvas</p>
            <p className="mt-1 text-sm text-muted">{canEdit ? 'Press S for a sticky note, R for a box, P to draw. Double-click to type.' : 'Nothing has been drawn here yet.'}</p>
          </div>
        </div>
      )}
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-xl border border-line bg-paper/95 p-1 shadow-lift backdrop-blur max-sm:bottom-[72px]">
        <IconButton label="Zoom out" shortcut="-" onClick={() => zoomBy(1 / 1.2)} className="size-8">
          <Minus />
        </IconButton>
        <button type="button" className="h-8 min-w-14 rounded-lg px-1 text-xs font-semibold tabular-nums text-ink-soft hover:bg-ink/5" onClick={() => setCamera({ ...cam.current, zoom: 1 })} aria-label="Reset zoom to 100%">
          {Math.round(camera.zoom * 100)}%
        </button>
        <IconButton label="Zoom in" shortcut="+" onClick={() => zoomBy(1.2)} className="size-8">
          <Plus />
        </IconButton>
        <IconButton label="Zoom to fit" shortcut="⇧1" onClick={fit} className="size-8">
          <Maximize />
        </IconButton>
      </div>
      <Minimap
        store={store}
        camera={camera}
        viewport={viewport}
        peers={peers}
        version={storeVersion}
        onNavigate={(c) => setCamera({ ...cam.current, x: c.x - size.current.w / 2 / cam.current.zoom, y: c.y - size.current.h / 2 / cam.current.zoom })}
      />
      {leader && (
        <div className="pointer-events-none absolute inset-0 z-20 border-[3px]" style={{ borderColor: leader.state.user.color }}>
          <div className="pointer-events-auto absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-white shadow-lift" style={{ background: leader.state.user.color }}>
            Following {leader.state.user.name}
            <button type="button" className="rounded-full bg-white/20 px-2 py-0.5 hover:bg-white/30" onClick={() => setFollowing(null)}>
              Stop
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RemoteCursors({ peers, camera }: { peers: ReturnType<typeof useRemotePeers>; camera: Camera }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden>
      {peers.map((p) => {
        if (p.state.view !== 'whiteboard' || !p.state.cursor) return null;
        const s = worldToScreen(p.state.cursor, camera);
        const color = p.state.user.color;
        return (
          <div key={p.clientId} className="absolute left-0 top-0 transition-transform duration-75 ease-linear" style={{ transform: `translate(${s.x}px, ${s.y}px)` }} data-testid="remote-cursor">
            <svg width="20" height="22" viewBox="0 0 20 22" className="drop-shadow-sm">
              <path d="M2 2l0 16l4.5-4.2l3.2 7l3-1.4l-3.2-6.8l6.2-.2z" fill={color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <span className="absolute left-4 top-[18px] whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow-card" style={{ background: color }}>
              {p.state.user.name.split(' ')[0]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function TextEditor({ shape, camera, onDone }: { shape: ShapeData; camera: Camera; onDone: () => void }) {
  const { session } = useBoard();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(shape.text);
  const pos = worldToScreen(shape, camera);
  const centered = shape.type === 'rect' || shape.type === 'ellipse' || shape.type === 'diamond';
  const padding = (shape.type === 'sticky' ? 14 : shape.type === 'text' ? 2 : 12) * camera.zoom;
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  useEffect(() => {
    if (document.activeElement !== ref.current) setValue(shape.text);
  }, [shape.text]);
  const finish = () => {
    if (shape.type === 'text' && !value.trim()) deleteShapes(session.doc, [shape.id]);
    onDone();
  };
  return (
    <textarea
      ref={ref}
      aria-label="Edit text"
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        const patch: ShapePatch = { text: e.target.value };
        if (shape.type === 'text') {
          const lines = e.target.value.split('\n').length;
          patch.h = Math.max(40, Math.ceil(lines * shape.fontSize * 1.3 + 8));
        }
        updateShapes(session.doc, { [shape.id]: patch });
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          finish();
        }
        e.stopPropagation();
      }}
      className="absolute z-[6] resize-none overflow-hidden bg-transparent leading-[1.3] text-ink outline-none"
      style={{
        left: pos.x,
        top: pos.y,
        width: shape.w * camera.zoom,
        height: Math.max(shape.h, shape.fontSize * 1.4) * camera.zoom,
        padding,
        paddingTop: centered ? Math.max(padding, (shape.h * camera.zoom) / 2 - (shape.fontSize * camera.zoom * 1.3) / 2) : padding,
        fontSize: shape.fontSize * camera.zoom,
        fontFamily: FONT_FAMILY,
        fontWeight: shape.type === 'text' ? 600 : 500,
        textAlign: centered ? 'center' : 'left',
        color: shape.type === 'sticky' ? '#221E2F' : shape.stroke,
        caretColor: '#E8622C',
      }}
    />
  );
}
