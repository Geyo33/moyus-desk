import { describe, expect, test } from 'vitest';
import { compareBatch, EXPECTED } from '../src/lib/grading/batchCheck';
import type { ItemResult } from '../src/lib/grading/checks';

/** Expected credits per id (grading-prompt.md § Expected results). */
const CREDITS: Record<string, number[]> = {
  t01: [1, 1, 1, 1], t02: [1, 0, 0.5, 1], t03: [0, 0, 0, 0], t04: [1, 0.5, 1, 0], t05: [1, 1, 1], t06: [1, 0, 0],
  t07: [0.5, 1, 0], t08: [1, 1, 1, 1], t09: [0, 0, 0, 0], t10: [1, 0.5, 0.5, 1], t11: [1, 1, 1, 1], t12: [0, 0, 0, 0],
  t13: [1, 0.5, 1, 0.5], t14: [1, 1, 0.5, 0.5], t15: [1], t16: [0],
};
const results = (over: Record<string, number[]> = {}) =>
  new Map<string, ItemResult>(Object.entries({ ...CREDITS, ...over }).map(([id, points]) => [id, { points, feedback: null }]));

describe('compareBatch', () => {
  test('the table has the 16 rows', () => {
    expect(EXPECTED.map((e) => e.id)).toEqual(Object.keys(CREDITS));
  });
  test('the expected credits match every row and the hard cases', () => {
    const r = compareBatch(results());
    expect(r.matched).toBe(16);
    expect(r.total).toBe(16);
    expect(r.hardCases).toBe(true);
    expect(r.rows.find((x) => x.id === 't02')!.got).toBeCloseTo(0.6667, 3);
    expect(r.text).toContain('matched 16/16 (bar 13)');
  });
  test('t03 given full marks: one miss and the hard cases fail', () => {
    const r = compareBatch(results({ t03: [1, 1, 1, 1] }));
    expect(r.matched).toBe(15);
    expect(r.hardCases).toBe(false);
    expect(r.rows.find((x) => x.id === 't03')!.ok).toBe(false);
  });
  test('a missing result counts as a miss', () => {
    const m = results();
    m.delete('t05');
    expect(compareBatch(m).matched).toBe(15);
  });
});
