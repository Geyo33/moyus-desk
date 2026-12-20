import { describe, expect, test } from 'vitest';
import { examPoints, isPerfect } from '../src/lib/rewards/points';
import { MILESTONES, milestoneName } from '../src/lib/rewards/milestones';

describe('examPoints', () => {
  test('score × graded × 5, rounded', () => {
    expect(examPoints(0.85, 20)).toBe(85);
    expect(examPoints(0.8, 5)).toBe(20);
    expect(examPoints(1, 0)).toBe(0);
    // 0.7 × 3 × 5 is 10.4999… in floats; still a half point, rounds up.
    expect(examPoints(0.7, 3)).toBe(11);
  });

  test('perfect adds a quarter, rounded down', () => {
    expect(examPoints(1, 10)).toBe(62);
    expect(examPoints(1, 20)).toBe(125);
  });

  test('isPerfect at 1 only', () => {
    expect(isPerfect(1)).toBe(true);
    expect(isPerfect(0.99)).toBe(false);
  });
});

describe('MILESTONES', () => {
  test('ids and items', () => {
    expect(MILESTONES.map((m) => m.id)).toEqual(['first_pass', 'first_perfect', 'passed_5', 'passed_10', 'passed_25', 'days_7', 'series_done']);
    expect(new Set(MILESTONES.map((m) => m.itemId)).size).toBe(MILESTONES.length);
    expect(MILESTONES[0]).toMatchObject({ itemId: 'grad_cap', name: 'Grad cap', rule: { kind: 'passed', need: 1 } });
    expect(milestoneName('first_pass')).toBe('Grad cap');
    expect(milestoneName('nope')).toBeNull();
  });
});
