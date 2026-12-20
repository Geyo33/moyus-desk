import { describe, expect, test } from 'vitest';
import { TopicSchema, type Topic } from '../src/lib/topics/schema';
import { EMPTY_FEEDBACK, applyResults, gradeAll, needsModel, toGradeBatch } from '../src/lib/study/modelBatch';
import type { ItemResult } from '../src/lib/grading/checks';

const topic: Topic = TopicSchema.parse({
  format: 'moyus-desk/topic',
  version: 1,
  meta: { title: 'T', level: 'B1', uiLanguage: 'en', targetLanguage: 'zh' },
  lessons: [{ id: 'l1', title: 'L', summary: 'S' }],
  exercises: [
    {
      id: 'o1', lesson: 'l1', type: 'open', grading: 'llm', difficulty: 2, prompt: 'Open prompt', explanation: 'E',
      answer: { reference: 'Ref', rubric: [{ point: 'P1', weight: 1 }, { point: 'P2', weight: 1 }], passMark: 0.6 },
      variants: [{
        prompt: 'Variant prompt', explanation: 'VE',
        answer: { reference: 'VRef', rubric: [{ point: 'VP1', weight: 3 }, { point: 'VP2', weight: 1 }], passMark: 0.8 },
      }],
    },
    {
      id: 's1', lesson: 'l1', type: 'short_text', grading: 'auto', difficulty: 1, prompt: 'Word?', explanation: 'E',
      llmFallback: true, answer: { accepted: ['同意'] },
    },
    {
      id: 'm1', lesson: 'l1', type: 'mcq', grading: 'auto', difficulty: 1, prompt: 'Pick', explanation: 'E',
      choices: ['a', 'b'], answer: { correct: [1] },
    },
  ],
});
const ex = (id: string) => topic.exercises.find((e) => e.id === id)!;

describe('needsModel', () => {
  test('open: empty or model', () => {
    expect(needsModel(ex('o1'), { text: '  ' }, false)).toBe('empty');
    expect(needsModel(ex('o1'), null, true)).toBe('empty');
    expect(needsModel(ex('o1'), { text: 'hi' }, false)).toBe('model');
  });
  test('llmFallback miss goes to the model only with model grading', () => {
    expect(needsModel(ex('s1'), { text: '赞同' }, true)).toBe('model');
    expect(needsModel(ex('s1'), { text: '赞同' }, false)).toBe('auto');
    expect(needsModel(ex('s1'), { text: '同意' }, true)).toBe('auto');
  });
});

describe('gradeAll', () => {
  test('empty open answer: 0 with the fixed feedback, not pending', () => {
    const [g] = gradeAll(topic, [{ exerciseId: 'o1', variantIndex: 0, answer: { text: '  ' } }], true);
    expect(g).toMatchObject({ score: 0, pending: false, passed: false, feedback: EMPTY_FEEDBACK });
    expect(EMPTY_FEEDBACK).toBe('No answer was given.');
  });
  test('answered open item is pending', () => {
    const [g] = gradeAll(topic, [{ exerciseId: 'o1', variantIndex: 0, answer: { text: 'hi' } }], false);
    expect(g).toMatchObject({ score: 0, pending: true, feedback: null, points: null });
  });
  test('llmFallback miss: pending with model grading, a plain 0 without', () => {
    const it = [{ exerciseId: 's1', variantIndex: 0, answer: { text: '赞同' } }];
    expect(gradeAll(topic, it, true)[0]).toMatchObject({ pending: true, score: 0 });
    expect(gradeAll(topic, it, false)[0]).toMatchObject({ pending: false, score: 0, passed: false });
  });
  test('llmFallback hit and auto items are graded with passed', () => {
    const g = gradeAll(topic, [
      { exerciseId: 's1', variantIndex: 0, answer: { text: '同意' } },
      { exerciseId: 'm1', variantIndex: 0, answer: { selected: [1] } },
    ], true);
    expect(g.map((x) => [x.score, x.passed, x.pending])).toEqual([[1, true, false], [1, true, false]]);
  });
  test('unknown exercise throws', () => {
    expect(() => gradeAll(topic, [{ exerciseId: 'zz', variantIndex: 0, answer: null }], true)).toThrow();
  });
});

describe('toGradeBatch', () => {
  test('uses the variant shown and topic languages; no weights or pass marks', () => {
    const b = toGradeBatch(topic, [
      { exerciseId: 'o1', variantIndex: 1, answer: { text: 'my answer' } },
      { exerciseId: 's1', variantIndex: 0, answer: { text: '赞同' } },
    ]);
    expect(b).toMatchObject({ uiLanguage: 'en', targetLanguage: 'zh', level: 'B1' });
    expect(b.items[0]).toEqual({ id: 'o1', kind: 'open', prompt: 'Variant prompt', reference: 'VRef', rubric: ['VP1', 'VP2'], answer: 'my answer' });
    expect(b.items[1]).toEqual({ id: 's1', kind: 'short_text', prompt: 'Word?', accepted: ['同意'], answer: '赞同' });
    const s = JSON.stringify(b);
    expect(s).not.toContain('weight');
    expect(s).not.toContain('passMark');
  });
});

describe('applyResults', () => {
  test('open: weighted score, passed against the shown passMark, feedback kept', () => {
    const r = new Map<string, ItemResult>([['o1', { points: [1, 0.5], feedback: 'Good.' }]]);
    const [g] = applyResults(topic, [{ exerciseId: 'o1', variantIndex: 0, answer: { text: 'x' } }], r);
    expect(g).toEqual({ exerciseId: 'o1', score: 0.75, passed: true, pending: false, feedback: 'Good.', points: [1, 0.5] });
    // Variant 1: weights 3,1 and passMark 0.8 → (3 + 0.5) / 4 = 0.875 passes; [0.5, 1] → 0.625 doesn't.
    const [v] = applyResults(topic, [{ exerciseId: 'o1', variantIndex: 1, answer: { text: 'x' } }], new Map([['o1', { points: [0.5, 1], feedback: null }]]));
    expect(v.score).toBeCloseTo(0.625);
    expect(v.passed).toBe(false);
  });
  test('llmFallback: 1 only for a full credit', () => {
    const it = [{ exerciseId: 's1', variantIndex: 0, answer: { text: '赞同' } }];
    expect(applyResults(topic, it, new Map([['s1', { points: [1], feedback: null }]]))[0]).toMatchObject({ score: 1, passed: true });
    expect(applyResults(topic, it, new Map([['s1', { points: [0.5], feedback: null }]]))[0]).toMatchObject({ score: 0, passed: false });
  });
});
