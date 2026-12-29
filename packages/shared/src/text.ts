import type * as Y from 'yjs';

export interface TextDiff {
  index: number;
  remove: number;
  insert: string;
}

/** Minimal single-splice diff between two strings (common prefix/suffix). */
export function diffText(prev: string, next: string): TextDiff | null {
  if (prev === next) return null;
  let start = 0;
  const minLen = Math.min(prev.length, next.length);
  while (start < minLen && prev.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev.charCodeAt(endPrev - 1) === next.charCodeAt(endNext - 1)) {
    endPrev--;
    endNext--;
  }
  return { index: start, remove: endPrev - start, insert: next.slice(start, endNext) };
}

/**
 * Apply the change from the Y.Text's current value to `next` as a minimal
 * splice so concurrent edits elsewhere in the text are preserved.
 */
export function applyTextChange(ytext: Y.Text, next: string): void {
  const diff = diffText(ytext.toString(), next);
  if (!diff) return;
  if (diff.remove > 0) ytext.delete(diff.index, diff.remove);
  if (diff.insert) ytext.insert(diff.index, diff.insert);
}
