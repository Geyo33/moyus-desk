import { describe, expect, test } from 'vitest';
import { ExerciseSchema, type Exercise } from '../src/lib/topics/schema';
import { examScore, fallbackScore, gradeItem, isPass, itemPassed, numericReadings, openScore } from '../src/lib/study/grade';

const base = { id: 'e', lesson: 'l1', grading: 'auto', difficulty: 1, prompt: 'P', explanation: 'E' };
const ex = (o: object): Exercise => ExerciseSchema.parse({ ...base, ...o });

describe('mcq', () => {
  const one = ex({ type: 'mcq', choices: ['a', 'b', 'c'], answer: { correct: [1] } });
  const two = ex({ type: 'mcq', choices: ['a', 'b', 'c'], answer: { correct: [0, 2] } });
  test('single correct: only the right tick scores', () => {
    expect(gradeItem(one, { selected: [1] })).toBe(1);
    expect(gradeItem(one, { selected: [1, 2] })).toBe(0);
    expect(gradeItem(one, { selected: [0, 1, 2] })).toBe(0);
  });
  test('multi correct: partial credit, wrong ticks subtract', () => {
    expect(gradeItem(two, { selected: [0] })).toBe(0.5);
    expect(gradeItem(two, { selected: [0, 2] })).toBe(1);
    expect(gradeItem(two, { selected: [0, 1, 2] })).toBe(0.5);
  });
  test('duplicates count once, out of range is wrong', () => {
    expect(gradeItem(two, { selected: [0, 0] })).toBe(0.5);
    expect(gradeItem(one, { selected: [9] })).toBe(0);
  });
  test('wrong shape scores 0', () => {
    expect(gradeItem(one, { text: 'x' })).toBe(0);
    expect(gradeItem(one, null)).toBe(0);
    expect(gradeItem(one, { selected: 'x' })).toBe(0);
  });
});

test('true_false', () => {
  const tf = ex({ type: 'true_false', answer: { value: true } });
  expect(gradeItem(tf, { value: true })).toBe(1);
  expect(gradeItem(tf, { value: false })).toBe(0);
  expect(gradeItem(tf, { selected: [] })).toBe(0);
});

describe('numeric', () => {
  const n = ex({ type: 'numeric', answer: { value: 12.5, tolerance: 0.1, unit: 'km' } });
  test('with or without unit, comma decimals, tolerance', () => {
    for (const t of ['12.5', '12.5 km', '12.5KM', '12,5km', '12.6']) expect(gradeItem(n, { text: t }), t).toBe(1);
  });
  test('outside tolerance or unparsable', () => {
    for (const t of ['12.7', 'abc', '']) expect(gradeItem(n, { text: t }), t).toBe(0);
  });
  test('numericReadings keeps a foreign unit unparsable', () => {
    expect(numericReadings('3 m', 'km')).toEqual([]);
    expect(numericReadings(' 3,25 ', null)).toEqual([3.25]);
  });
  test('numericReadings strips only the whole unit', () => {
    expect(numericReadings('5 mm', 'm')).toEqual([]);
    expect(numericReadings('5mm', 'm')).toEqual([]);
    expect(numericReadings('5 m', 'm')).toEqual([5]);
  });
  test('numericReadings takes plain decimals only', () => {
    expect(numericReadings('0x5', null)).toEqual([]);
    expect(numericReadings('1e3', null)).toEqual([]);
    expect(numericReadings('Infinity', null)).toEqual([]);
    expect(numericReadings('-2,5 km', 'km')).toEqual([-2.5]);
    expect(numericReadings('.5', null)).toEqual([0.5]);
    expect(numericReadings('+3', null)).toEqual([3]);
    expect(numericReadings('12,', null)).toEqual([12]);
  });
  test('one separator before three digits reads both ways', () => {
    expect(numericReadings('1,000', null)).toEqual([1, 1000]);
    expect(numericReadings('12,500', null)).toEqual([12.5, 12500]);
    expect(numericReadings('1.500', null)).toEqual([1.5, 1500]);
    expect(numericReadings('-1,000 km', 'km')).toEqual([-1, -1000]);
    expect(numericReadings('1234,567', null)).toEqual([1234.567]);
    expect(numericReadings('0.500', null)).toEqual([0.5]);
    expect(numericReadings('-0,250', null)).toEqual([-0.25]);
    expect(numericReadings('00,500', null)).toEqual([0.5]);
  });
  test('several groups or mixed separators read one way', () => {
    expect(numericReadings('1,000,000', null)).toEqual([1000000]);
    expect(numericReadings('1.000.000', null)).toEqual([1000000]);
    expect(numericReadings('12,500.5', null)).toEqual([12500.5]);
    expect(numericReadings('12.500,5', null)).toEqual([12500.5]);
    expect(numericReadings('1,000,000.25 km', 'km')).toEqual([1000000.25]);
  });
  test('bad grouping is not a number', () => {
    for (const t of ['1,00,000', '1234,567.8', '1,000.000,5', '1,0000,000', ',000,000', '1,000,', '1.000,000.5'])
      expect(numericReadings(t, null), t).toEqual([]);
  });
  test('grades right when either reading is', () => {
    const thousand = ex({ type: 'numeric', answer: { value: 1000, tolerance: 0 } });
    const one = ex({ type: 'numeric', answer: { value: 1, tolerance: 0 } });
    for (const t of ['1,000', '1.000', '1000', '1000.0']) expect(gradeItem(thousand, { text: t }), t).toBe(1);
    expect(gradeItem(one, { text: '1,000' })).toBe(1);
    expect(gradeItem(thousand, { text: '1,00' })).toBe(0);
    expect(gradeItem(thousand, { text: '1,000,000' })).toBe(0);
    const big = ex({ type: 'numeric', answer: { value: 12500, tolerance: 0 } });
    expect(gradeItem(big, { text: '12,500' })).toBe(1);
  });
});

describe('short_text', () => {
  test('normalised match', () => {
    expect(gradeItem(ex({ type: 'short_text', answer: { accepted: ['Fui'] } }), { text: 'fui.' })).toBe(1);
  });
  test('accent flag', () => {
    const relaxed = ex({ type: 'short_text', answer: { accepted: ['cafe'], accents: false } });
    const strict = ex({ type: 'short_text', answer: { accepted: ['cafe'], accents: true } });
    expect(gradeItem(relaxed, { text: 'café' })).toBe(1);
    expect(gradeItem(strict, { text: 'café' })).toBe(0);
  });
  test('case flag', () => {
    expect(gradeItem(ex({ type: 'short_text', answer: { accepted: ['Fui'], caseSensitive: true } }), { text: 'fui' })).toBe(0);
  });
});

test('cloze: share of blanks, missing ones wrong, case ignored', () => {
  const c = ex({ type: 'cloze', prompt: 'a ___ b ___', answer: { blanks: [['uno'], ['Dos', 'two']] } });
  expect(gradeItem(c, { blanks: ['UNO', 'x'] })).toBe(0.5);
  expect(gradeItem(c, { blanks: ['uno'] })).toBe(0.5);
  expect(gradeItem(c, { blanks: ['uno', 'dos'] })).toBe(1);
});

test('ordering: share in the right position', () => {
  const o = ex({ type: 'ordering', answer: { order: ['a', 'b', 'c'] } });
  expect(gradeItem(o, { order: ['a', 'c', 'b'] })).toBeCloseTo(1 / 3);
});

test('matching: share of pairs, any order', () => {
  const m = ex({ type: 'matching', answer: { pairs: [['a', 'x'], ['b', 'y'], ['c', 'z']] } });
  expect(gradeItem(m, { pairs: [['c', 'z'], ['a', 'x'], ['b', 'z']] })).toBeCloseTo(2 / 3);
});

test('examScore weights by difficulty', () => {
  expect(examScore([{ difficulty: 1, score: 1 }, { difficulty: 3, score: 0 }])).toBe(0.25);
  expect(examScore([])).toBe(0);
});

test('isPass edge', () => {
  expect(isPass(0.7, 0.7)).toBe(true);
  expect(isPass(0.6999, 0.7)).toBe(false);
});

describe('model grading maths', () => {
  test('openScore: Σ credit × weight / Σ weight (t02 of the expected table)', () => {
    const w = [{ weight: 2 }, { weight: 1 }, { weight: 2 }, { weight: 1 }];
    expect(openScore(w, [1, 0, 0.5, 1])).toBeCloseTo(0.6667, 4);
    expect(openScore(w, [0, 0, 0, 0])).toBe(0);
  });
  test('fallbackScore: 1 only for a full credit', () => {
    expect(fallbackScore([1])).toBe(1);
    expect(fallbackScore([0.5])).toBe(0);
    expect(fallbackScore([])).toBe(0);
  });
  test('itemPassed: open against passMark, others at 1', () => {
    const open = ex({ type: 'open', grading: 'llm', answer: { reference: 'R', rubric: [{ point: 'p', weight: 1 }], passMark: 0.6 } });
    expect(itemPassed(open, 0.6)).toBe(true);
    expect(itemPassed(open, 0.59)).toBe(false);
    const tf = ex({ type: 'true_false', answer: { value: true } });
    expect(itemPassed(tf, 1)).toBe(true);
    expect(itemPassed(tf, 0.99)).toBe(false);
  });
});
