import { describe, expect, test } from 'vitest';
import { mulberry32 } from '../src/lib/study/cycle';
import { countChars, countWords, shuffleAwayFrom, toPanelExercise, toPayload } from '../src/lib/study/present';
import { SAMPLES } from '../src/lib/topics/samples';
import { TopicSchema, type Exercise, type Topic } from '../src/lib/topics/schema';

const sample = (name: string): Topic => TopicSchema.parse(JSON.parse(SAMPLES.find((s) => s.name === name)!.text));
const ex = (o: object) => o as Exercise;

describe('toPanelExercise', () => {
  test('ordering items are never in the correct order', () => {
    const e = ex({ id: 'x', type: 'ordering', prompt: 'P', answer: { order: ['a', 'b', 'c'] }, variants: [] });
    for (let seed = 0; seed < 200; seed++) {
      const p = toPanelExercise(e, mulberry32(seed));
      if (p.type !== 'ordering') throw new Error('type');
      expect(p.items).not.toEqual(['a', 'b', 'c']);
      expect([...p.items].sort()).toEqual(['a', 'b', 'c']);
    }
  });

  test('matching right column is never in answer order', () => {
    const e = ex({ id: 'x', type: 'matching', prompt: 'P', answer: { pairs: [['1', 'x'], ['2', 'y']] }, variants: [] });
    for (let seed = 0; seed < 200; seed++) {
      const p = toPanelExercise(e, mulberry32(seed));
      if (p.type !== 'matching') throw new Error('type');
      expect(p.left).toEqual(['1', '2']);
      expect(p.right).toEqual(['y', 'x']);
    }
  });

  test('cloze prompt is split at its blanks', () => {
    const p = toPanelExercise(ex({ id: 'x', type: 'cloze', prompt: 'Yo ___ al ___.', answer: { blanks: [['a'], ['b']] } }), mulberry32(1));
    expect(p).toEqual({ type: 'cloze', parts: ['Yo ', ' al ', '.'] });
  });

  test('numeric shows the unit only', () => {
    const p = toPanelExercise(ex({ id: 'x', type: 'numeric', prompt: 'P', answer: { value: 8, tolerance: 1, unit: 'km' } }), mulberry32(1));
    expect(p).toEqual({ type: 'numeric', prompt: 'P', unit: 'km' });
  });

  test('open: prompt and limits only, never the reference or rubric', () => {
    const e = ex({ id: 'x', type: 'open', prompt: 'P', maxChars: 80, answer: { reference: 'SECRET', rubric: [{ point: 'R', weight: 1 }], passMark: 0.6 } });
    expect(toPanelExercise(e, mulberry32(1))).toEqual({ type: 'open', prompt: 'P', maxWords: null, maxChars: 80 });
  });
});

describe('countWords and countChars', () => {
  test('spaces split words; each Han or kana character is a word', () => {
    expect(countWords('I like tea')).toBe(3);
    expect(countWords('我喜欢茶')).toBe(4);
    expect(countWords('我 like 茶!')).toBe(3);
    expect(countWords('ひらがなカ')).toBe(5);
    expect(countWords('  ')).toBe(0);
  });
  test('characters leave out whitespace', () => {
    expect(countChars(' a b\n')).toBe(2);
    expect(countChars('我喜欢喝绿茶')).toBe(6);
  });
});

describe('toPayload', () => {
  const t = sample('general-knowledge');

  test('carries no answer, explanation or summary', () => {
    for (const e of t.exercises) {
      const json = JSON.stringify(toPayload(t, e.id, 0, 'cycle', mulberry32(1)));
      expect(json).not.toContain('"answer"');
      expect(json).not.toContain('explanation');
      expect(json).not.toContain(e.explanation);
      for (const l of t.lessons) expect(json).not.toContain(l.summary);
    }
  });

  test('variant 1 uses the variant prompt; lesson title and topic title included', () => {
    const p = toPayload(t, 'ex-001', 1, 'dev', mulberry32(1));
    expect(p.exercise).toMatchObject({ type: 'mcq', prompt: 'Which continent has the smallest land area?' });
    expect(p).toMatchObject({ mode: 'dev', topicTitle: t.meta.title, lessonTitle: "Earth's geography", targetLanguage: null });
  });
});

describe('shuffleAwayFrom', () => {
  test('a single item stays as is', () => {
    expect(shuffleAwayFrom(['a'], ['a'], mulberry32(1))).toEqual(['a']);
  });
});
