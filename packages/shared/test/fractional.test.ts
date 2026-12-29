import { describe, expect, it } from 'vitest';
import { compareRanked, generateKeyBetween, generateNKeysBetween, isValidKey, rankForIndex } from '../src/fractional.js';

describe('fractional indexing', () => {
  it('generates keys between bounds', () => {
    const a = generateKeyBetween(null, null);
    const b = generateKeyBetween(a, null);
    const c = generateKeyBetween(null, a);
    const mid = generateKeyBetween(a, b);
    expect(c < a && a < mid && mid < b).toBe(true);
  });

  it('never produces keys ending in the smallest digit', () => {
    let lo: string | null = null;
    let hi: string | null = generateKeyBetween(null, null);
    for (let i = 0; i < 200; i++) {
      const k = generateKeyBetween(lo, hi);
      expect(isValidKey(k)).toBe(true);
      if (i % 2) lo = k;
      else hi = k;
    }
  });

  it('keeps order under 1000 repeated inserts at the front, middle and end', () => {
    const keys: string[] = [generateKeyBetween(null, null)];
    for (let i = 0; i < 1000; i++) {
      const pos = i % 3 === 0 ? 0 : i % 3 === 1 ? keys.length : Math.floor(keys.length / 2);
      const k = generateKeyBetween(keys[pos - 1] ?? null, keys[pos] ?? null);
      keys.splice(pos, 0, k);
    }
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('generates N sorted keys', () => {
    const keys = generateNKeysBetween(null, null, 10);
    expect(keys).toHaveLength(10);
    expect([...keys].sort()).toEqual(keys);
    const inner = generateNKeysBetween(keys[2]!, keys[3]!, 5);
    expect(inner.every((k) => k > keys[2]! && k < keys[3]!)).toBe(true);
    expect([...inner].sort()).toEqual(inner);
  });

  it('rejects invalid input', () => {
    expect(() => generateKeyBetween('b', 'a')).toThrow();
    expect(() => generateKeyBetween('a0', null)).toThrow();
    expect(() => generateKeyBetween('A', null)).toThrow();
  });

  it('breaks rank ties by id', () => {
    const items = [
      { id: 'b', rank: 'i' },
      { id: 'a', rank: 'i' },
      { id: 'c', rank: 'h' },
    ];
    expect(items.sort(compareRanked).map((i) => i.id)).toEqual(['c', 'a', 'b']);
  });

  it('rankForIndex handles tied neighbours from concurrent inserts', () => {
    const sorted = [{ rank: 'h' }, { rank: 'i' }, { rank: 'i' }, { rank: 'k' }];
    const r = rankForIndex(sorted, 2);
    expect(r > 'i' && r < 'k').toBe(true);
    expect(rankForIndex([], 0)).toBe('i');
    expect(rankForIndex(sorted, 99) > 'k').toBe(true);
  });
});
