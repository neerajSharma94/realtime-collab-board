import { type Bounds, type Camera, type Point, shapeBounds, unionBounds } from '@corkloom/shared';
import { useEffect, useRef } from 'react';
import type { RemotePeer } from '../../lib/collab/hooks';
import type { ShapeStore } from './store';

const W = 200;
const H = 128;

/**
 * Live overview of the whole canvas: every shape, your viewport (vermilion)
 * and each collaborator's viewport in their colour. Click or drag to jump.
 */
export function Minimap({
  store,
  camera,
  viewport,
  peers,
  version,
  onNavigate,
}: {
  store: ShapeStore;
  camera: Camera;
  viewport: { w: number; h: number };
  peers: RemotePeer[];
  version: number;
  onNavigate: (center: Point) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mapping = useRef<{ world: Bounds; scale: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const view: Bounds = { x: camera.x, y: camera.y, w: viewport.w / camera.zoom, h: viewport.h / camera.zoom };
    const peerViews = peers
      .filter((p) => p.state.view === 'whiteboard' && p.state.camera)
      .map((p) => {
        const c = p.state.camera!;
        return { color: p.state.user.color, b: { x: c.x, y: c.y, w: c.w / c.zoom, h: c.h / c.zoom } };
      });
    const shapeBoxes: { b: Bounds; fill: string }[] = [];
    for (const id of store.ordered) {
      const s = store.shapes.get(id);
      if (!s || s.type === 'arrow') continue;
      shapeBoxes.push({ b: shapeBounds(s), fill: s.type === 'draw' ? s.stroke : s.fill === 'transparent' ? '#D8CDBB' : s.fill });
    }
    const world = unionBounds([view, ...peerViews.map((p) => p.b), ...shapeBoxes.map((s) => s.b)]) ?? view;
    const pad = 8;
    const scale = Math.min((W - pad * 2) / world.w, (H - pad * 2) / world.h);
    const ox = (W - world.w * scale) / 2 - world.x * scale;
    const oy = (H - world.h * scale) / 2 - world.y * scale;
    mapping.current = { world, scale, ox, oy };
    const tx = (b: Bounds) => [b.x * scale + ox, b.y * scale + oy, Math.max(1.5, b.w * scale), Math.max(1.5, b.h * scale)] as const;

    for (const { b, fill } of shapeBoxes) {
      ctx.fillStyle = fill;
      ctx.fillRect(...tx(b));
    }
    for (const p of peerViews) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.strokeRect(...tx(p.b));
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#E8622C';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(232, 98, 44, 0.08)';
    ctx.fillRect(...tx(view));
    ctx.strokeRect(...tx(view));
  }, [store, camera, viewport, peers, version]);

  const navigate = (e: React.PointerEvent) => {
    const m = mapping.current;
    if (!m) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onNavigate({ x: (e.clientX - rect.left - m.ox) / m.scale, y: (e.clientY - rect.top - m.oy) / m.scale });
  };

  return (
    <div className="absolute bottom-3 right-3 z-10 overflow-hidden rounded-xl border border-line bg-paper/95 shadow-lift backdrop-blur max-md:hidden">
      <canvas
        ref={ref}
        style={{ width: W, height: H }}
        className="block cursor-crosshair"
        aria-label="Minimap: click to move the view"
        role="img"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          navigate(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && navigate(e)}
      />
    </div>
  );
}
