import { describe, expect, test } from 'vitest';
import { buildResults, formatAnswer, formatKey } from '../src/lib/study/results';
import type { ExamDetail, ExamRow } from '../src/lib/study/repo';
import { ExerciseSchema, type Exercise } from '../src/lib/topics/schema';
import { makeTopic } from './helpers/topics';

const base = { id: 'e', lesson: 'l1', grading: 'auto', difficulty: 1, prompt: 'P', explanation: 'E' };
const ex = (o: object): Exercise => ExerciseSchema.parse({ ...base, ...o });

describe('formatAnswer / formatKey', () => {
  test('mcq: choice texts in file order', () => {
    const e = ex({ type: 'mcq', choices: ['a', 'b', 'c'], answer: { correct: [0, 2] } });
    expect(formatKey(e)).toBe('a; c');
    expect(formatAnswer(e, { selected: [2, 0] })).toBe('a; c');
    expect(formatAnswer(e, { text: 'x' })).toBe('—');
  });
  test('true_false', () => {
    const e = ex({ type: 'true_false', answer: { value: true } });
    expect(formatKey(e)).toBe('True');
    expect(formatAnswer(e, { value: false })).toBe('False');
  });
  test('numeric: raw text, key with unit', () => {
    expect(formatKey(ex({ type: 'numeric', answer: { value: 12.5, unit: 'km' } }))).toBe('12.5 km');
    expect(formatKey(ex({ type: 'numeric', answer: { value: 3 } }))).toBe('3');
    expect(formatAnswer(ex({ type: 'numeric', answer: { value: 3 } }), { text: '12,5' })).toBe('12,5');
  });
  test('short_text: first accepted answer', () => {
    expect(formatKey(ex({ type: 'short_text', answer: { accepted: ['Fui', 'fui'] } }))).toBe('Fui');
  });
  test('cloze: blanks joined, empty blank as a dash', () => {
    const e = ex({ type: 'cloze', prompt: 'a ___ b ___', answer: { blanks: [['uno'], ['dos', 'two']] } });
    expect(formatKey(e)).toBe('uno / dos');
    expect(formatAnswer(e, { blanks: ['x', ''] })).toBe('x / —');
  });
  test('ordering and matching', () => {
    expect(formatKey(ex({ type: 'ordering', answer: { order: ['a', 'b', 'c'] } }))).toBe('a → b → c');
    expect(formatKey(ex({ type: 'matching', answer: { pairs: [['a', 'x'], ['b', 'y']] } }))).toBe('a – x; b – y');
    expect(formatAnswer(ex({ type: 'matching', answer: { pairs: [['a', 'x']] } }), { pairs: [['a', 'y']] })).toBe('a – y');
  });
});

const exam = (o: Partial<ExamRow> = {}): ExamRow => ({
  id: 1, cycleId: 1, topicId: 't', kind: 'first', itemCount: 2, score: 0.5, passed: false, examMs: 0,
  gradedAt: '2026-11-23T10:00:00.000Z', revealedAt: '2026-11-23T10:01:00.000Z', seenAt: null,
  status: 'done', attempts: 0, nextRetryAt: null, lastError: null, pendingCount: 0, points: null, ...o,
});

test('buildResults: items in position order, variant content, lessons, history', () => {
  const topic = makeTopic({ autoCount: 2, openCount: 0 });
  const d: ExamDetail = {
    exam: exam(),
    topic,
    items: [
      { exerciseId: 'a0', variantIndex: 0, position: 0, score: 1, answer: { value: true }, passed: null, feedback: null },
      { exerciseId: 'a1', variantIndex: 1, position: 3, score: 0, answer: { value: false }, passed: null, feedback: null },
    ],
  };
  const older = exam({ id: 0, kind: 'first', score: 0.9, passed: true });
  const r = buildResults(d, [d.exam, older]);
  expect(r).toMatchObject({ examId: 1, topicTitle: 'Test topic', kind: 'first', score: 0.5, passed: false, passScore: 0.7 });
  expect(r.items.map((i) => i.prompt)).toEqual(['Auto 0', 'Auto 1 variant']);
  expect(r.items[1]).toMatchObject({ lessonTitle: 'Lesson one', yourAnswer: 'False', rightAnswer: 'True', score: 0, explanation: 'V' });
  expect(r.lessons).toEqual([{ title: 'Lesson one', summary: 'Secret summary' }]);
  expect(r.history.map((h) => h.examId)).toEqual([1, 0]);
});

test('buildResults: points for the exam and each history row', () => {
  const topic = makeTopic({ autoCount: 1, openCount: 0 });
  const d: ExamDetail = { exam: exam({ points: 12, passed: true }), topic, items: [] };
  const r = buildResults(d, [d.exam, exam({ id: 0, points: null })]);
  expect(r.points).toBe(12);
  expect(r.history.map((h) => h.points)).toEqual([12, null]);
});

test('buildResults: open items carry the reference, feedback and their own pass', () => {
  const topic = makeTopic({ autoCount: 1, openCount: 1 });
  const d: ExamDetail = {
    exam: exam(),
    topic,
    items: [
      { exerciseId: 'a0', variantIndex: 0, position: 0, score: 1, answer: { value: true }, passed: null, feedback: null },
      { exerciseId: 'o0', variantIndex: 0, position: 1, score: 0.75, answer: { text: 'mine' }, passed: true, feedback: 'Good.' },
    ],
  };
  const r = buildResults(d, [d.exam]);
  expect(r.items[0]).toMatchObject({ kind: 'auto', passed: true, feedback: null });
  expect(r.items[1]).toMatchObject({ kind: 'open', passed: true, feedback: 'Good.', rightAnswer: 'R', yourAnswer: 'mine', score: 0.75 });
});
