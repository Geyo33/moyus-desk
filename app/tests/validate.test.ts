import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatIssue, validateTopic, validateTopicText, type Issue } from '../src/lib/topics/validate';

const example = () => JSON.parse(readFileSync(new URL('./fixtures/core-example.json', import.meta.url), 'utf8'));
const testData = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

const mcq = (id: string, extra: object = {}) => ({
  id, lesson: 'l1', type: 'mcq', grading: 'auto', difficulty: 1,
  prompt: `Which one? ${id}`, choices: ['a', 'b', 'c'], answer: { correct: [0] }, explanation: 'E',
  variants: [{ prompt: `Variant ${id}`, choices: ['d', 'e', 'f'], answer: { correct: [1] }, explanation: 'E' }],
  ...extra,
});
const shortText = (id: string, accepted: string[], extra: object = {}) => ({
  id, lesson: 'l1', type: 'short_text', grading: 'auto', difficulty: 1,
  prompt: `Say it ${id}`, answer: { accepted }, explanation: 'E',
  variants: [{ prompt: `Again ${id}`, answer: { accepted: [`other-${id}`] }, explanation: 'E' }],
  ...extra,
});
/** A topic with the given exercises and exercisesPerCycle matching their count (min 10 allowed by schema). */
const topic = (exercises: object[], extra: object = {}) => ({
  format: 'moyus-desk/topic',
  version: 1,
  meta: { title: 'T' },
  lessons: [{ id: 'l1', title: 'L', summary: 'S' }],
  exercises,
  session: { exercisesPerCycle: 10, passScore: 0.7 },
  ...extra,
});

const has = (list: Issue[], match: Partial<Issue> & { text?: RegExp }) =>
  list.some(
    (i) =>
      (match.exerciseId === undefined || i.exerciseId === match.exerciseId) &&
      (match.variant === undefined || i.variant === match.variant) &&
      (match.text === undefined || match.text.test(i.message)),
  );

describe('validateTopic errors', () => {
  test('exercisesPerCycle under 10 is an error by default, allowed with minPerCycle', () => {
    const five = topic([mcq('ex-1'), mcq('ex-2'), mcq('ex-3'), mcq('ex-4'), mcq('ex-5')], { session: { exercisesPerCycle: 5, passScore: 0.7 } });
    expect(validateTopic(five).errors.map(formatIssue).join()).toContain('session.exercisesPerCycle');
    expect(validateTopic(five, { minPerCycle: 5 }).errors).toEqual([]);
  });

  test('clean core example has no errors', () => {
    const v = validateTopic(example());
    expect(v.errors).toEqual([]);
    expect(v.topic).not.toBeNull();
  });

  test('duplicate exercise id', () => {
    const v = validateTopic(topic([mcq('ex-1'), mcq('ex-1', { prompt: 'other' })]));
    expect(has(v.errors, { exerciseId: 'ex-1', text: /duplicate/i })).toBe(true);
    expect(v.topic).toBeNull();
  });

  test('duplicate lesson id', () => {
    const t = topic([mcq('ex-1')]);
    t.lessons.push({ id: 'l1', title: 'again', summary: '' });
    expect(has(validateTopic(t).errors, { text: /lesson.*l1/i })).toBe(true);
  });

  test('missing lesson', () => {
    expect(has(validateTopic(topic([mcq('ex-1', { lesson: 'l9' })])).errors, { exerciseId: 'ex-1', text: /l9/ })).toBe(true);
  });

  test('llm grading on an mcq', () => {
    expect(has(validateTopic(topic([mcq('ex-1', { grading: 'llm' })])).errors, { exerciseId: 'ex-1', text: /grading/ })).toBe(true);
  });

  test('auto grading on an open exercise', () => {
    const raw = example();
    raw.exercises[1].grading = 'auto';
    expect(has(validateTopic(raw).errors, { exerciseId: 'ex-002', text: /grading/ })).toBe(true);
  });

  test('mcq index out of range', () => {
    const v = validateTopic(topic([mcq('ex-1', { answer: { correct: [3] } })]));
    expect(has(v.errors, { exerciseId: 'ex-1', text: /only 3 choices/ })).toBe(true);
  });

  test('mcq with no correct choice', () => {
    expect(has(validateTopic(topic([mcq('ex-1', { answer: { correct: [] } })])).errors, { exerciseId: 'ex-1' })).toBe(true);
  });

  test('mcq duplicate correct index', () => {
    expect(has(validateTopic(topic([mcq('ex-1', { answer: { correct: [1, 1] } })])).errors, { exerciseId: 'ex-1' })).toBe(true);
  });

  test('mcq duplicate choice', () => {
    expect(has(validateTopic(topic([mcq('ex-1', { choices: ['a', 'a', 'c'] })])).errors, { exerciseId: 'ex-1', text: /choice/ })).toBe(true);
  });

  test('cloze blank count differs from ___ count', () => {
    const ex = {
      id: 'ex-1', lesson: 'l1', type: 'cloze', grading: 'auto', difficulty: 1,
      prompt: 'Yo ___ al ___.', answer: { blanks: [['fui']] }, explanation: 'E',
    };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', text: /blank/ })).toBe(true);
  });

  test('cloze blank with no accepted answer', () => {
    const ex = {
      id: 'ex-1', lesson: 'l1', type: 'cloze', grading: 'auto', difficulty: 1,
      prompt: 'Yo ___.', answer: { blanks: [[]] }, explanation: 'E',
    };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', text: /blank/ })).toBe(true);
  });

  test('ordering with one item', () => {
    const ex = {
      id: 'ex-1', lesson: 'l1', type: 'ordering', grading: 'auto', difficulty: 1,
      prompt: 'Order', answer: { order: ['a'] }, explanation: 'E',
    };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', text: /item/ })).toBe(true);
  });

  test('matching duplicate right item', () => {
    const ex = {
      id: 'ex-1', lesson: 'l1', type: 'matching', grading: 'auto', difficulty: 1,
      prompt: 'Match', answer: { pairs: [['a', 'x'], ['b', 'x']] }, explanation: 'E',
    };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', text: /right/ })).toBe(true);
  });

  test('numeric negative tolerance', () => {
    const ex = {
      id: 'ex-1', lesson: 'l1', type: 'numeric', grading: 'auto', difficulty: 1,
      prompt: 'How many', answer: { value: 3, tolerance: -1, unit: null }, explanation: 'E',
    };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', text: /tolerance/ })).toBe(true);
  });

  test('open with an empty rubric', () => {
    const raw = example();
    raw.exercises[1].answer.rubric = [];
    expect(has(validateTopic(raw).errors, { exerciseId: 'ex-002', text: /rubric/ })).toBe(true);
  });

  test('the same rules run on variants', () => {
    const ex = mcq('ex-1');
    ex.variants[0].answer = { correct: [5] };
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', variant: 1, text: /only 3 choices/ })).toBe(true);
  });

  test('schema failures point at the exercise and variant', () => {
    const ex = mcq('ex-1');
    delete (ex.variants[0] as { choices?: string[] }).choices;
    expect(has(validateTopic(topic([ex])).errors, { exerciseId: 'ex-1', variant: 1, text: /choices/ })).toBe(true);
  });

  test('continues: true is reported', () => {
    expect(has(validateTopic({ ...example(), continues: true }).errors, { text: /first part of a long reply/ })).toBe(true);
  });

  test('continues: false is fine', () => {
    expect(validateTopic({ ...example(), continues: false }).errors).toEqual([]);
  });

  test('a parse failure is one error', () => {
    const v = validateTopicText('{');
    expect(v.errors).toHaveLength(1);
    expect(v.errors[0].message).toMatch(/Not valid JSON/);
    expect(v.topic).toBeNull();
  });
});

describe('validateTopic warnings', () => {
  test('fewer than 70% of exercises have a variant', () => {
    const v = validateTopic(topic([mcq('ex-1'), mcq('ex-2', { variants: [] })]));
    expect(has(v.warnings, { text: /variant/ })).toBe(true);
  });

  test('the same correct answer twice, after normalising', () => {
    const v = validateTopic(topic([shortText('ex-1', ['Fui']), shortText('ex-2', ['fui.'])]));
    expect(has(v.warnings, { text: /same correct answer/i })).toBe(true);
  });

  test('mcq prompt hints the count', () => {
    const v = validateTopic(topic([mcq('ex-1', { prompt: 'Select all that apply' })]));
    expect(has(v.warnings, { exerciseId: 'ex-1', text: /how many/ })).toBe(true);
  });

  test('short_text answer longer than 4 words', () => {
    const v = validateTopic(topic([shortText('ex-1', ['a b c d e'])]));
    expect(has(v.warnings, { exerciseId: 'ex-1', text: /short phrase/ })).toBe(true);
  });

  test('short_text answer longer than 8 characters in Chinese', () => {
    const t = topic([shortText('ex-1', ['一二三四五六七八九'])]);
    (t.meta as Record<string, unknown>).targetLanguage = 'zh';
    expect(has(validateTopic(t).warnings, { exerciseId: 'ex-1', text: /short phrase/ })).toBe(true);
  });

  test('prompt over 600 characters', () => {
    const v = validateTopic(topic([mcq('ex-1', { prompt: 'x'.repeat(601) })]));
    expect(has(v.warnings, { exerciseId: 'ex-1', text: /600/ })).toBe(true);
  });

  test('exercise count differs from exercisesPerCycle', () => {
    const v = validateTopic(topic([mcq('ex-1'), mcq('ex-2')], { session: { exercisesPerCycle: 20, passScore: 0.7 } }));
    expect(has(v.warnings, { text: /20/ })).toBe(true);
    expect(v.errors).toEqual([]);
  });
});

describe('real topic files', () => {
  for (const f of ['v1-gpt-test4-chinese-open.json', 'v2-claude-test4-chinese-open.json']) {
    test(`${f} has no errors`, () => {
      const v = validateTopicText(testData(f));
      if (v.warnings.length) console.info(f, v.warnings.map(formatIssue));
      expect(v.errors.map(formatIssue)).toEqual([]);
    });
  }
});

describe('formatIssue', () => {
  test('with exercise and variant', () => {
    expect(formatIssue({ exerciseId: 'ex-015', variant: 1, message: 'm' })).toBe('ex-015, variant 1: m');
  });
  test('with exercise only', () => {
    expect(formatIssue({ exerciseId: 'ex-015', message: 'm' })).toBe('ex-015: m');
  });
  test('file level', () => {
    expect(formatIssue({ message: 'm' })).toBe('m');
  });
});

describe('validator fixes', () => {
  test('a one-part series is a plain topic', () => {
    const v = validateTopic({ ...example(), series: { part: 1, of: 1 } });
    expect(v.errors).toEqual([]);
    expect(v.topic && 'series' in v.topic && v.topic.series !== undefined).toBe(false);
  });

  test('part past of is an error', () => {
    const v = validateTopic({ ...example(), series: { part: 2, of: 1 } });
    expect(v.topic).toBeNull();
    expect(v.errors.map((e) => e.message)).toContain('series.part is 2 but series.of is 1');
  });

  test('the continues error says what to do', () => {
    const v = validateTopic({ ...example(), continues: true });
    expect(v.errors.map((e) => e.message)).toContain('Only the first part of a long reply ("continues": true). Import it with Import ▸ Paste to add the rest.');
  });
});
