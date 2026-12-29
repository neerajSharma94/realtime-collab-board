/**
 * Fractional indexing: string keys that sort lexicographically and allow
 * inserting a new key between any two existing keys without renumbering.
 *
 * Used for ordering kanban columns/cards and whiteboard z-order inside a CRDT:
 * a move only rewrites the moved item's key, so concurrent moves of different
 * items never conflict.
 *
 * Invariant: keys never end with the smallest digit ("0"), which guarantees
 * there is always room to insert before any key.
 */
export const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const SMALLEST = DIGITS[0]!;

function digitValue(ch: string): number {
  const v = DIGITS.indexOf(ch);
  if (v < 0) throw new Error(`invalid fractional index digit: ${ch}`);
  return v;
}

export function isValidKey(key: string): boolean {
  if (key.length === 0 || key.endsWith(SMALLEST)) return false;
  for (const ch of key) if (!DIGITS.includes(ch)) return false;
  return true;
}

/** Returns a key strictly between `a` and `b` (`''` = -infinity, `null` = +infinity). */
function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`midpoint: ${a} >= ${b}`);
  if (b !== null) {
    // Skip the shared prefix (treating a missing digit in `a` as "0").
    let n = 0;
    while ((a[n] ?? SMALLEST) === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? digitValue(a[0]!) : 0;
  const digitB = b !== null ? digitValue(b[0]!) : DIGITS.length;
  if (digitB - digitA > 1) {
    return DIGITS[Math.round((digitA + digitB) / 2)]!;
  }
  // Digits are consecutive.
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS[digitA]! + midpoint(a.slice(1), null);
}

/**
 * Generate a key that sorts strictly after `a` and strictly before `b`.
 * Pass `null` for an open end.
 */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null && !isValidKey(a)) throw new Error(`invalid key: ${a}`);
  if (b !== null && !isValidKey(b)) throw new Error(`invalid key: ${b}`);
  if (a !== null && b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  return midpoint(a ?? '', b);
}

/** Generate `n` evenly-distributed keys between `a` and `b`. */
export function generateNKeysBetween(a: string | null, b: string | null, n: number): string[] {
  if (n <= 0) return [];
  if (n === 1) return [generateKeyBetween(a, b)];
  if (b === null) {
    const keys: string[] = [];
    let prev = a;
    for (let i = 0; i < n; i++) {
      prev = generateKeyBetween(prev, null);
      keys.push(prev);
    }
    return keys;
  }
  if (a === null) {
    const keys: string[] = [];
    let next = b;
    for (let i = 0; i < n; i++) {
      next = generateKeyBetween(null, next);
      keys.push(next);
    }
    return keys.reverse();
  }
  const mid = Math.floor(n / 2);
  const c = generateKeyBetween(a, b);
  return [...generateNKeysBetween(a, c, mid), c, ...generateNKeysBetween(c, b, n - mid - 1)];
}

/** Compare items by rank, breaking ties (possible after concurrent inserts) by id. */
export function compareRanked<T extends { rank: string; id: string }>(x: T, y: T): number {
  if (x.rank < y.rank) return -1;
  if (x.rank > y.rank) return 1;
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}

/**
 * Compute a rank to place an item at `index` within an already-sorted list
 * (which must not contain the item being placed). Handles tied neighbours,
 * which can appear when two peers insert at the same spot concurrently.
 */
export function rankForIndex(sorted: readonly { rank: string }[], index: number): string {
  const i = Math.max(0, Math.min(index, sorted.length));
  const prev = i > 0 ? sorted[i - 1]!.rank : null;
  let next: string | null = i < sorted.length ? sorted[i]!.rank : null;
  if (prev !== null && next !== null && prev >= next) {
    // Tied neighbours: find the first strictly greater rank after `prev`.
    next = null;
    for (let j = i; j < sorted.length; j++) {
      if (sorted[j]!.rank > prev) {
        next = sorted[j]!.rank;
        break;
      }
    }
  }
  return generateKeyBetween(prev, next);
}
