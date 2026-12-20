import { describe, expect, test } from 'vitest';
import { drawCycle, mulberry32 } from '../src/lib/study/cycle';
import { makeTopic } from './helpers/topics';

describe('drawCycle', () => {
  const topic = makeTopic({ autoCount: 6, openCount: 2 });

  test('every auto exercise once, originals only, open left out', () => {
    const items = drawCycle(topic, mulberry32(1));
    expect(items.map((i) => i.exerciseId).sort()).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5']);
    expect(items.every((i) => i.variantIndex === 0)).toBe(true);
  });

  test('same seed, same order', () => {
    expect(drawCycle(topic, mulberry32(7))).toEqual(drawCycle(topic, mulberry32(7)));
  });

  test('easier exercises tend to come first', () => {
    const difficulty = new Map(topic.exercises.map((e) => [e.id, e.difficulty]));
    const sum = { 1: 0, 3: 0 };
    for (let seed = 0; seed < 500; seed++) {
      drawCycle(topic, mulberry32(seed)).forEach((it, pos) => {
        const d = difficulty.get(it.exerciseId)!;
        if (d === 1 || d === 3) sum[d] += pos;
      });
    }
    expect(sum[1]).toBeLessThan(sum[3]);
  });

  test('mulberry32 stays in [0, 1)', () => {
    const r = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = r();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

test('drawCycle order is unchanged by the orderByDifficulty refactor', () => {
  const ids = drawCycle(makeTopic({ autoCount: 6, openCount: 2 }), mulberry32(1)).map((i) => i.exerciseId);
  expect(ids.join(',')).toBe('a1,a0,a5,a3,a2,a4');
});

test('drawCycle includes open exercises only withOpen', () => {
  const topic = makeTopic({ autoCount: 3, openCount: 2 });
  expect(drawCycle(topic, mulberry32(1), true).map((i) => i.exerciseId).sort()).toEqual(['a0', 'a1', 'a2', 'o0', 'o1']);
  expect(drawCycle(topic, mulberry32(1), false).map((i) => i.exerciseId).sort()).toEqual(['a0', 'a1', 'a2']);
});
