import { type ShapeData, expandBounds, getShapes, shapeBounds, unionBounds } from '@corkloom/shared';
import type * as Y from 'yjs';
import { drawShape } from './render';

/** Render the whole whiteboard to a PNG blob (2x scale, padded, on the canvas colour). */
export async function whiteboardToPng(doc: Y.Doc, scale = 2): Promise<Blob | null> {
  const shapes = getShapes(doc);
  const byId = new Map<string, ShapeData>(shapes.map((s) => [s.id, s]));
  const bounds = unionBounds(shapes.map((s) => shapeBounds(s, byId)));
  if (!bounds) return null;
  const b = expandBounds(bounds, 48);
  const maxSide = 8000;
  const s = Math.min(scale, maxSide / b.w, maxSide / b.h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w * s);
  canvas.height = Math.ceil(b.h * s);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  await document.fonts.ready;
  ctx.fillStyle = '#FBF8F3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, -b.x * s, -b.y * s);
  for (const shape of shapes) drawShape(ctx, shape, { zoom: s, byId });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
