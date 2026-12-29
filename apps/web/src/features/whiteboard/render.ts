import { type Bounds, type Camera, type Point, type ShapeData, connectorPoints, shapeBounds } from '@corkloom/shared';
import { getStroke } from 'perfect-freehand';

export const FONT_FAMILY = '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif';
export const SELECTION_COLOR = '#E8622C';

// ------------------------------------------------------------------ text

interface TextLayout {
  lines: string[];
  lineHeight: number;
}
const layoutCache = new Map<string, TextLayout>();

export function layoutText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, fontSize: number, weight = 500): TextLayout {
  const key = `${weight}|${fontSize}|${Math.round(maxWidth)}|${text}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  ctx.font = `${weight} ${fontSize}px ${FONT_FAMILY}`;
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const candidate = line + w;
      if (ctx.measureText(candidate).width > maxWidth && line.trim()) {
        lines.push(line.trimEnd());
        line = w.trimStart();
        // Break very long words.
        while (ctx.measureText(line).width > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else line = candidate;
    }
    lines.push(line.trimEnd());
  }
  const layout = { lines, lineHeight: fontSize * 1.3 };
  if (layoutCache.size > 2000) layoutCache.clear();
  layoutCache.set(key, layout);
  return layout;
}

function drawText(ctx: CanvasRenderingContext2D, s: ShapeData, align: 'center' | 'top-left', color: string, padding: number) {
  if (!s.text) return;
  const weight = s.type === 'text' ? 600 : 500;
  const { lines, lineHeight } = layoutText(ctx, s.text, Math.max(10, s.w - padding * 2), s.fontSize, weight);
  ctx.font = `${weight} ${s.fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  const total = lines.length * lineHeight;
  ctx.save();
  ctx.beginPath();
  ctx.rect(s.x, s.y, s.w, s.h);
  ctx.clip();
  if (align === 'center') {
    ctx.textAlign = 'center';
    let y = s.y + s.h / 2 - total / 2 + lineHeight / 2;
    for (const line of lines) {
      ctx.fillText(line, s.x + s.w / 2, y);
      y += lineHeight;
    }
  } else {
    ctx.textAlign = 'left';
    let y = s.y + padding + lineHeight / 2;
    for (const line of lines) {
      ctx.fillText(line, s.x + padding, y);
      y += lineHeight;
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ freehand

const strokeCache = new WeakMap<number[], { width: number; path: Path2D }>();

function freehandPath(points: number[], width: number): Path2D {
  const cached = strokeCache.get(points);
  if (cached && cached.width === width) return cached.path;
  const input: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i += 2) input.push([points[i]!, points[i + 1]!]);
  const outline = getStroke(input, { size: width * 2.2, thinning: 0.55, smoothing: 0.6, streamline: 0.45, simulatePressure: true });
  const path = new Path2D();
  if (outline.length) {
    path.moveTo(outline[0]![0]!, outline[0]![1]!);
    for (let i = 1; i < outline.length; i++) {
      const [x0, y0] = outline[i - 1]!;
      const [x1, y1] = outline[i]!;
      path.quadraticCurveTo(x0!, y0!, (x0! + x1!) / 2, (y0! + y1!) / 2);
    }
    path.closePath();
  }
  strokeCache.set(points, { width, path });
  return path;
}

// ------------------------------------------------------------------ shapes

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function arrowHead(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(angle - Math.PI / 7), to.y - size * Math.sin(angle - Math.PI / 7));
  ctx.lineTo(to.x - size * Math.cos(angle + Math.PI / 7), to.y - size * Math.sin(angle + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

export interface DrawOptions {
  zoom: number;
  byId: ReadonlyMap<string, ShapeData>;
  /** Skip text of the shape being edited in the DOM overlay. */
  editingId?: string | null;
  lowDetail?: boolean;
}

export function drawShape(ctx: CanvasRenderingContext2D, s: ShapeData, opts: DrawOptions): void {
  const hasFill = s.fill && s.fill !== 'transparent';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (s.type) {
    case 'sticky': {
      if (!opts.lowDetail) {
        ctx.save();
        ctx.shadowColor = 'rgba(34, 30, 47, 0.16)';
        ctx.shadowBlur = 14 * Math.min(1, opts.zoom);
        ctx.shadowOffsetY = 4 * Math.min(1, opts.zoom);
        ctx.fillStyle = s.fill;
        roundRect(ctx, s.x, s.y, s.w, s.h, 4);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = s.fill;
        ctx.fillRect(s.x, s.y, s.w, s.h);
      }
      // Folded-corner hint: a darker strip at the top.
      ctx.fillStyle = 'rgba(34, 30, 47, 0.05)';
      ctx.fillRect(s.x, s.y, s.w, Math.min(10, s.h / 6));
      if (s.id !== opts.editingId && !opts.lowDetail) drawText(ctx, s, 'top-left', '#221E2F', 14);
      break;
    }
    case 'rect':
    case 'ellipse':
    case 'diamond': {
      ctx.beginPath();
      if (s.type === 'rect') roundRect(ctx, s.x, s.y, s.w, s.h, 10);
      else if (s.type === 'ellipse') ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
      else {
        ctx.moveTo(s.x + s.w / 2, s.y);
        ctx.lineTo(s.x + s.w, s.y + s.h / 2);
        ctx.lineTo(s.x + s.w / 2, s.y + s.h);
        ctx.lineTo(s.x, s.y + s.h / 2);
        ctx.closePath();
      }
      if (hasFill) {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.strokeWidth > 0) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.strokeWidth;
        ctx.stroke();
      }
      if (s.id !== opts.editingId && !opts.lowDetail) drawText(ctx, s, 'center', s.stroke === 'transparent' ? '#221E2F' : s.stroke, 12);
      break;
    }
    case 'text': {
      if (s.id !== opts.editingId) drawText(ctx, { ...s, h: Math.max(s.h, s.fontSize * 1.4) }, 'top-left', s.stroke, 2);
      break;
    }
    case 'arrow': {
      const [a, b] = connectorPoints(s, opts.byId);
      ctx.strokeStyle = s.stroke;
      ctx.fillStyle = s.stroke;
      ctx.lineWidth = s.strokeWidth;
      const head = Math.max(10, s.strokeWidth * 4.5);
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      // Stop the line short of the tip so the head stays crisp.
      const end = { x: b.x - ((b.x - a.x) / len) * head * 0.6, y: b.y - ((b.y - a.y) / len) * head * 0.6 };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      arrowHead(ctx, a, b, head);
      break;
    }
    case 'draw': {
      if (!s.points?.length) break;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.fillStyle = s.stroke;
      ctx.fill(freehandPath(s.points, s.strokeWidth));
      ctx.restore();
      break;
    }
  }
}

// ------------------------------------------------------------------ scene

export function drawGrid(ctx: CanvasRenderingContext2D, cam: Camera, width: number, height: number, dpr: number): void {
  let step = 24;
  while (step * cam.zoom < 14) step *= 4;
  const size = Math.max(1, Math.min(1.6, cam.zoom)) * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#D8CDBB';
  const startX = Math.floor(cam.x / step) * step;
  const startY = Math.floor(cam.y / step) * step;
  const endX = cam.x + width / cam.zoom;
  const endY = cam.y + height / cam.zoom;
  for (let x = startX; x <= endX; x += step) {
    const sx = (x - cam.x) * cam.zoom * dpr;
    for (let y = startY; y <= endY; y += step) {
      const sy = (y - cam.y) * cam.zoom * dpr;
      ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
    }
  }
}

export function setWorldTransform(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number): void {
  ctx.setTransform(cam.zoom * dpr, 0, 0, cam.zoom * dpr, -cam.x * cam.zoom * dpr, -cam.y * cam.zoom * dpr);
}

/** Outline in world space with a constant on-screen line width. */
export function outlineBounds(ctx: CanvasRenderingContext2D, b: Bounds, zoom: number, color: string, pad = 4, dash?: number[]) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 / zoom;
  if (dash) ctx.setLineDash(dash.map((d) => d / zoom));
  const p = pad / zoom;
  ctx.strokeRect(b.x - p, b.y - p, b.w + p * 2, b.h + p * 2);
  ctx.restore();
}

export function outlineShape(ctx: CanvasRenderingContext2D, s: ShapeData, zoom: number, color: string, byId: ReadonlyMap<string, ShapeData>) {
  if (s.type === 'arrow') {
    const [a, b] = connectorPoints(s, byId);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = s.strokeWidth + 6 / zoom;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  outlineBounds(ctx, shapeBounds(s), zoom, color, 3);
}

export function drawLabelTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, zoom: number) {
  ctx.save();
  const fs = 11 / zoom;
  ctx.font = `600 ${fs}px ${FONT_FAMILY}`;
  const w = ctx.measureText(text).width + 10 / zoom;
  const h = 17 / zoom;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y - h - 3 / zoom, w, h, 4 / zoom);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 5 / zoom, y - h / 2 - 3 / zoom);
  ctx.restore();
}

