import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEV_SAMPLES, SAMPLES, SOLAR_SERIES_ID } from '../src/lib/topics/samples';
import { formatIssue, validateTopicText } from '../src/lib/topics/validate';
import { AUTO_TYPES, type Topic } from '../src/lib/topics/schema';
import { accentsFor } from '../src/lib/topics/accents';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const topics = () => SAMPLES.map((s) => ({ name: s.name, v: validateTopicText(s.text) }));

const SINGLE = ['general-knowledge', 'spanish-basics'];
const SOLAR = SAMPLES.filter((s) => s.name.startsWith('solar-system-')).map((s) => s.name);
const topicOf = (name: string) => topics().find((x) => x.name === name)!.v.topic as Topic;

describe('sample topics', () => {
  test('the sample set, in order', () => {
    expect(SAMPLES.map((s) => s.name)).toEqual(['general-knowledge', 'spanish-basics', 'chinese-conversation', ...SOLAR]);
    expect(SOLAR.length).toBeGreaterThanOrEqual(2);
    expect(SOLAR).toEqual(SOLAR.map((_, i) => `solar-system-${i + 1}`));
  });

  for (const { name, v } of topics()) {
    test(`${name}: no errors and no warnings`, () => {
      expect(v.errors.map(formatIssue)).toEqual([]);
      expect(v.warnings.map(formatIssue)).toEqual([]);
    });

    test(`${name}: every exercise has a variant`, () => {
      for (const ex of (v.topic as Topic).exercises) expect(ex.variants.length, ex.id).toBeGreaterThanOrEqual(1);
    });
  }

  for (const name of [...SINGLE, ...SOLAR]) {
    test(`${name}: 10 exercises, none open`, () => {
      const t = topicOf(name);
      expect(t.exercises).toHaveLength(10);
      for (const ex of t.exercises) expect(ex.type, ex.id).not.toBe('open');
    });
  }

  test('chinese-conversation: B1 Chinese, 20 exercises, 2 open', () => {
    const t = topicOf('chinese-conversation');
    expect(t.meta.level).toContain('B1');
    expect(t.meta.targetLanguage).toBe('zh');
    expect(t.exercises).toHaveLength(20);
    expect(t.exercises.filter((e) => e.type === 'open')).toHaveLength(2);
  });

  test('solar parts form one series with the fixed id', () => {
    const parts = SOLAR.map(topicOf);
    parts.forEach((t, i) => {
      expect(t.series?.id).toBe(SOLAR_SERIES_ID);
      expect(t.series?.part).toBe(i + 1);
      expect(t.series?.of).toBe(SOLAR.length);
    });
  });

  test('general knowledge no longer covers the solar system (the series does)', () => {
    const t = topicOf('general-knowledge');
    const texts = [...t.lessons.map((l) => `${l.title} ${l.summary ?? ''}`), ...t.exercises.map((e) => JSON.stringify(e))];
    for (const x of texts) expect(x).not.toMatch(/solar system|planet/i);
  });

  test('together they cover every auto type', () => {
    const types = new Set(topics().flatMap(({ v }) => (v.topic as Topic).exercises.map((e) => e.type)));
    for (const t of AUTO_TYPES) expect(types).toContain(t);
  });

  test('spanish-basics targets Spanish with cloze and short_text', () => {
    const t = topicOf('spanish-basics');
    expect(t.meta.targetLanguage).toBe('es');
    const types = t.exercises.map((e) => e.type);
    expect(types).toContain('cloze');
    expect(types).toContain('short_text');
  });

  test('meta ids are distinct UUIDs, and differ from the test fixtures (imported copies stay separate)', () => {
    const ids = topics().map(({ v }) => (v.topic as Topic).meta.id);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(new Set(ids).size).toBe(SAMPLES.length);
    for (const f of ['v2-claude-test4-chinese-open.json', 'series-solar-part1.json', 'series-solar-part2.json']) {
      const fx = JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
      expect(ids).not.toContain(fx.meta.id);
      if (fx.series?.id) expect(fx.series.id).not.toBe(SOLAR_SERIES_ID);
    }
  });
});

describe('dev sample', () => {
  const dev = DEV_SAMPLES.find((s) => s.name === 'dev-quick-check')!;
  test('valid only with its own minimum, no warnings', () => {
    const v = validateTopicText(dev.text, { minPerCycle: dev.minPerCycle });
    expect(v.errors.map(formatIssue)).toEqual([]);
    expect(v.warnings.map(formatIssue)).toEqual([]);
    expect(validateTopicText(dev.text).errors).not.toEqual([]);
  });

  test('5 exercises, 2 open, each with a variant, cycle of 5', () => {
    const t = validateTopicText(dev.text, { minPerCycle: 5 }).topic as Topic;
    expect(t.exercises).toHaveLength(5);
    expect(t.exercises.filter((e) => e.type === 'open')).toHaveLength(2);
    for (const ex of t.exercises) expect(ex.variants.length, ex.id).toBeGreaterThanOrEqual(1);
    expect(t.session).toEqual({ exercisesPerCycle: 5, passScore: 0.7 });
    expect(t.meta.id).toMatch(UUID);
  });
});

describe('accentsFor', () => {
  test('Spanish has ñ', () => expect(accentsFor('es')).toContain('ñ'));
  test('no row for Chinese or no language', () => {
    expect(accentsFor('zh')).toEqual([]);
    expect(accentsFor(null)).toEqual([]);
  });
});
