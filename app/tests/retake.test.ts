import { describe, expect, test } from 'vitest';
import { mulberry32 } from '../src/lib/study/cycle';
import { buildRetake, drawReplay, pickVariant, type UsedVariants } from '../src/lib/study/retake';
import { ExerciseSchema } from '../src/lib/topics/schema';
import { makeTopic } from './helpers/topics';

const tf = (variants: number) =>
  ExerciseSchema.parse({
    id: 'e', lesson: 'l1', type: 'true_false', grading: 'auto', difficulty: 1, prompt: 'P', explanation: 'E',
    answer: { value: true },
    variants: Array.from({ length: variants }, () => ({ prompt: 'V', explanation: 'E', answer: { value: false } })),
  });

describe('pickVariant', () => {
  test('lowest unused variant, else the original', () => {
    expect(pickVariant(tf(2), new Set([0]))).toBe(1);
    expect(pickVariant(tf(2), new Set([0, 1]))).toBe(2);
    expect(pickVariant(tf(2), new Set([0, 1, 2]))).toBe(0);
    expect(pickVariant(tf(0), new Set([0]))).toBe(0);
    expect(pickVariant(tf(1), undefined)).toBe(1);
  });
});

/** Every auto exercise answered once as its original. */
const firstCycleUsed = (ids: string[]): UsedVariants => new Map(ids.map((id) => [id, new Set([0])]));
const autoIds = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`);
const graded = (ids: string[], missed: string[]) => ids.map((id) => ({ exerciseId: id, passed: !missed.includes(id) }));

describe('buildRetake', () => {
  const topic = makeTopic({ autoCount: 8, openCount: 1 });
  const ids = autoIds(8);

  test('pads 2 missed to 5, no open, no duplicates, missed included', () => {
    const r = buildRetake(topic, graded(ids, ['a1', 'a4']), firstCycleUsed(ids), mulberry32(3));
    const got = r.map((i) => i.exerciseId);
    expect(got).toHaveLength(5);
    expect(new Set(got).size).toBe(5);
    expect(got).toEqual(expect.arrayContaining(['a1', 'a4']));
    expect(got.some((id) => id.startsWith('o'))).toBe(false);
    expect(r.every((i) => i.variantIndex === 1)).toBe(true);
  });

  test('6 missed → 6 items, no padding', () => {
    const missed = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'];
    const r = buildRetake(topic, graded(ids, missed), firstCycleUsed(ids), mulberry32(3));
    expect(r.map((i) => i.exerciseId).sort()).toEqual(missed);
  });

  test('padding prefers exercises with an unused variant', () => {
    const used = firstCycleUsed(ids);
    used.set('a5', new Set([0, 1])); // a5 has no unused variant left
    for (let seed = 0; seed < 50; seed++) {
      const r = buildRetake(topic, graded(ids, ['a0', 'a1', 'a2', 'a3']), used, mulberry32(seed));
      expect(r.map((i) => i.exerciseId)).not.toContain('a5');
    }
  });

  test('every variant used → originals', () => {
    const used: UsedVariants = new Map(ids.map((id) => [id, new Set([0, 1])]));
    const r = buildRetake(topic, graded(ids, ['a0']), used, mulberry32(1));
    expect(r.every((i) => i.variantIndex === 0)).toBe(true);
  });

  test('topic with 3 auto exercises: all of them', () => {
    const small = makeTopic({ autoCount: 3, openCount: 0 });
    const r = buildRetake(small, graded(autoIds(3), ['a1']), firstCycleUsed(autoIds(3)), mulberry32(1));
    expect(r.map((i) => i.exerciseId).sort()).toEqual(['a0', 'a1', 'a2']);
  });

  test('retake of a retake: missed come back with their next variant or the original', () => {
    const used: UsedVariants = new Map(ids.map((id) => [id, new Set([0])]));
    for (const id of ['a0', 'a1', 'a2', 'a3', 'a4']) used.get(id)!.add(1);
    const retake = ['a0', 'a1', 'a2', 'a3', 'a4'].map((id) => ({ exerciseId: id, passed: id !== 'a2' }));
    const r = buildRetake(topic, retake, used, mulberry32(2));
    expect(r).toHaveLength(5);
    expect(r.find((i) => i.exerciseId === 'a2')!.variantIndex).toBe(0);
    // Padding prefers a5–a7, which still have variant 1 unused.
    expect(r.filter((i) => ['a5', 'a6', 'a7'].includes(i.exerciseId))).toHaveLength(3);
  });
});

describe('drawReplay', () => {
  const topic = makeTopic({ autoCount: 4, openCount: 1 });
  test('after a first cycle every item is variant 1', () => {
    const r = drawReplay(topic, firstCycleUsed(autoIds(4)), mulberry32(1));
    expect(r.map((i) => i.exerciseId).sort()).toEqual(autoIds(4));
    expect(r.every((i) => i.variantIndex === 1)).toBe(true);
  });
  test('all used → originals', () => {
    const used: UsedVariants = new Map(autoIds(4).map((id) => [id, new Set([0, 1])]));
    expect(drawReplay(topic, used, mulberry32(1)).every((i) => i.variantIndex === 0)).toBe(true);
  });
});

describe('open exercises in retakes', () => {
  /** o0 has one variant: a retake shows it. */
  const topic = (() => {
    const t = makeTopic({ autoCount: 6, openCount: 1 });
    const o = t.exercises.find((e) => e.id === 'o0')!;
    o.variants = [{ prompt: 'Open variant', explanation: 'E', answer: { reference: 'R2', rubric: [{ point: 'P', weight: 1 }], passMark: 0.6 } }] as typeof o.variants;
    return t;
  })();
  const ids = [...autoIds(6), 'o0'];
  const input = (missed: string[]) => ids.map((id) => ({ exerciseId: id, passed: !missed.includes(id) }));

  test('a missed open item comes back as its unused variant withOpen', () => {
    const r = buildRetake(topic, input(['o0']), firstCycleUsed(ids), mulberry32(1), true);
    expect(r.find((i) => i.exerciseId === 'o0')).toEqual({ exerciseId: 'o0', variantIndex: 1 });
  });
  test('without a provider it is left out; padding is auto only', () => {
    const r = buildRetake(topic, input(['o0']), firstCycleUsed(ids), mulberry32(1), false);
    expect(r.map((i) => i.exerciseId)).not.toContain('o0');
    expect(r).toHaveLength(5);
  });
  test('drawReplay withOpen includes open exercises', () => {
    expect(drawReplay(topic, firstCycleUsed(ids), mulberry32(1), true).map((i) => i.exerciseId)).toContain('o0');
    expect(drawReplay(topic, firstCycleUsed(ids), mulberry32(1)).map((i) => i.exerciseId)).not.toContain('o0');
  });
});
