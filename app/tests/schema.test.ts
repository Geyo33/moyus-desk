import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { TopicSchema, contentOf, type Topic } from '../src/lib/topics/schema';
import { decodeTopic, encodeTopic } from '../src/lib/topics/encode';

const example = () => JSON.parse(readFileSync(new URL('./fixtures/core-example.json', import.meta.url), 'utf8'));

const minimal = () => ({
  format: 'moyus-desk/topic',
  version: 1,
  meta: { title: 'T' },
  lessons: [{ id: 'l1', title: 'L', summary: 'S' }],
  exercises: [
    {
      id: 'ex-1', lesson: 'l1', type: 'true_false', grading: 'auto', difficulty: 1,
      prompt: 'P', answer: { value: true }, explanation: 'E',
    },
  ],
});

describe('TopicSchema', () => {
  test('reads the old desktop-student/topic id and normalises it', () => {
    const t = TopicSchema.parse({ ...minimal(), format: 'desktop-student/topic' });
    expect(t.format).toBe('moyus-desk/topic');
  });

  test('rejects an unknown format id', () => {
    expect(TopicSchema.safeParse({ ...minimal(), format: 'other/topic' }).success).toBe(false);
  });

  test('parses the core spec example', () => {
    expect(TopicSchema.safeParse(example()).success).toBe(true);
  });

  test('applies defaults on a minimal topic', () => {
    const t = TopicSchema.parse(minimal());
    expect(t.exercises[0].variants).toEqual([]);
    expect(t.session).toEqual({ exercisesPerCycle: 20, passScore: 0.7 });
    expect(t.meta.uiLanguage).toBe('en');
    expect(t.meta.targetLanguage).toBeNull();
  });

  test('drops unknown keys', () => {
    const t = TopicSchema.parse({ ...minimal(), extra: 1 });
    expect('extra' in t).toBe(false);
  });

  test('rejects an mcq without choices', () => {
    const raw = example();
    delete raw.exercises[0].choices;
    expect(TopicSchema.safeParse(raw).success).toBe(false);
  });
});

describe('contentOf', () => {
  test('variant 1 takes variants[0] fields over the original', () => {
    const t = TopicSchema.parse(example());
    const c = contentOf(t.exercises[0], 1);
    expect(c.prompt).toBe('El lunes pasado nosotros ___ a Madrid.');
    expect(c.id).toBe('ex-001');
    expect(c.type).toBe('mcq');
    expect(c.difficulty).toBe(1);
  });

  test('variant 0 is the original', () => {
    const t = TopicSchema.parse(example());
    expect(contentOf(t.exercises[0], 0).prompt).toBe('Ayer yo ___ al cine.');
  });

  test('out of range throws', () => {
    const t = TopicSchema.parse(example());
    expect(() => contentOf(t.exercises[0], 3)).toThrow(RangeError);
  });
});

describe('encodeTopic', () => {
  test('round trips non-Latin text', () => {
    const t: Topic = TopicSchema.parse({ ...minimal(), meta: { title: '实用中文 – é ñ ü' } });
    expect(decodeTopic(encodeTopic(t))).toEqual(t);
  });
});
