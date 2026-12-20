import { describe, expect, test } from 'vitest';
import { fileNameFor, planSeriesSave, prepareForSave, previewFacts, sameTopic } from '../src/lib/topics/saveTopic';
import { TopicSchema } from '../src/lib/topics/schema';
import { makeTopic } from './helpers/topics';

describe('prepareForSave', () => {
  test('fresh topic and series ids, continues dropped', () => {
    let n = 0;
    const t = { ...makeTopic({ id: 'old' }), series: { id: 'old-s', part: 1, of: 2 }, continues: true };
    const out = prepareForSave(t, () => `id${++n}`);
    expect(out.meta.id).toBe('id1');
    expect(out.series).toEqual({ id: 'id2', part: 1, of: 2 });
    expect('continues' in out).toBe(false);
    expect(out.format).toBe('moyus-desk/topic');
    expect(TopicSchema.safeParse(out).success).toBe(true);
  });

  test('no series stays no series', () => {
    expect('series' in prepareForSave(makeTopic(), () => 'x')).toBe(false);
  });
});

describe('fileNameFor', () => {
  test('with moyu', () => {
    expect(fileNameFor('Solar', ['Solar.moyu'], 'moyu')).toBe('Solar -2.moyu');
    expect(fileNameFor('Solar', ['Solar.json'], 'moyu')).toBe('Solar.moyu');
    expect(fileNameFor('Solar', ['SOLAR.MOYU', 'Solar -2.moyu'], 'moyu')).toBe('Solar -3.moyu');
  });

  test('characters Windows forbids become dashes', () => {
    expect(fileNameFor('What? A/B: "x"', [])).toBe('What- A-B- -x.json');
  });
  test('reserved names', () => {
    expect(fileNameFor('nul', [])).toBe('nul-topic.json');
    expect(fileNameFor('COM3', [])).toBe('COM3-topic.json');
  });
  test('a reserved name before the first dot is reserved too', () => {
    expect(fileNameFor('Aux. verbs', [])).toBe('Aux-topic. verbs.json');
    expect(fileNameFor('con.txt notes', [])).toBe('con-topic.txt notes.json');
    expect(fileNameFor('LPT¹', [])).toBe('LPT¹-topic.json');
    expect(fileNameFor('Auxiliary verbs', [])).toBe('Auxiliary verbs.json');
  });
  test('keeps Vietnamese and Chinese letters', () => {
    expect(fileNameFor('Tiếng Việt 1', [])).toBe('Tiếng Việt 1.json');
    expect(fileNameFor('汉语 第一课', [])).toBe('汉语 第一课.json');
  });
  test('a taken name gets -2, -3 (any case)', () => {
    expect(fileNameFor('Tiếng Việt 1', ['tiếng việt 1.json'])).toBe('Tiếng Việt 1 -2.json');
    expect(fileNameFor('A', ['a.json', 'A -2.JSON'])).toBe('A -3.json');
  });
  test('long titles are cut, trailing dots and spaces trimmed, empty → topic', () => {
    expect(fileNameFor('x'.repeat(200), []).length).toBe(60 + '.json'.length);
    // The cut never splits an emoji (a lone half can't be sent to Rust).
    expect(fileNameFor('x'.repeat(59) + '🌍 planets', [])).toBe('x'.repeat(59) + '🌍.json');
    expect(fileNameFor('Notes...  ', [])).toBe('Notes.json');
    expect(fileNameFor('???', [])).toBe('topic.json');
    expect(fileNameFor('a\tb\n c', [])).toBe('a b c.json');
  });
});

describe('sameTopic', () => {
  test('ids do not count, content does', () => {
    const a = makeTopic({ id: 'x' });
    expect(sameTopic(a, { ...a, meta: { ...a.meta, id: 'y' } })).toBe(true);
    const b = structuredClone(a);
    b.exercises[0].prompt = 'changed';
    expect(sameTopic(a, b)).toBe(false);
  });
  test('a topic with no id matches its saved copy (key order does not count)', () => {
    const a = makeTopic();
    const saved = { ...a, meta: { title: a.meta.title, id: 'x', uiLanguage: a.meta.uiLanguage, targetLanguage: a.meta.targetLanguage } };
    expect(sameTopic(a, saved)).toBe(true);
  });
});

describe('previewFacts', () => {
  test('counts by type, offline, sample from the first non-open exercise', () => {
    expect(previewFacts(makeTopic({ autoCount: 3, openCount: 2 }))).toEqual({
      counts: [['true_false', 3], ['open', 2]],
      offline: false,
      sample: 'Auto 0',
    });
    expect(previewFacts(makeTopic({ autoCount: 1, openCount: 0 })).offline).toBe(true);
  });
  test('only open exercises: sample is the first one', () => {
    expect(previewFacts(makeTopic({ autoCount: 0, openCount: 1 })).sample).toBe('Open 0');
  });
});

describe('planSeriesSave', () => {
  const parts = () => [1, 2].map((p) => ({ ...makeTopic({ title: 'Same' }), series: { part: p, of: 2 } }));
  const session = { exercisesPerCycle: 15, passScore: 0.8 };

  test('every part gets the same series id and its own meta id', () => {
    let n = 0;
    const files = planSeriesSave(parts(), session, [], () => `id${++n}`);
    const ts = files.map((f) => JSON.parse(f.text));
    expect(new Set(ts.map((t) => t.series.id)).size).toBe(1);
    expect(new Set(ts.map((t) => t.meta.id)).size).toBe(2);
    expect(ts[0].series.id).not.toBe(ts[0].meta.id);
    expect(ts.map((t) => t.series.part)).toEqual([1, 2]);
  });

  test('names are unique across parts and against taken ones', () => {
    expect(planSeriesSave(parts(), session, ['same.json']).map((f) => f.name)).toEqual(['Same -2.json', 'Same -3.json']);
  });

  test('the session is applied to every part', () => {
    for (const f of planSeriesSave(parts(), session, [])) expect(JSON.parse(f.text).session).toEqual(session);
  });

  test('text is pretty JSON with a final newline', () => {
    expect(planSeriesSave(parts(), session, [])[0].text.endsWith('}\n')).toBe(true);
  });
});

describe('save fixes', () => {
  test('planSeriesSave sets each part\'s series from its place', () => {
    const ps = [makeTopic({ title: 'A' }), { ...makeTopic({ title: 'B' }), series: undefined }];
    const ts = planSeriesSave(ps, { exercisesPerCycle: 10, passScore: 0.7 }, []).map((f) => JSON.parse(f.text));
    expect(ts.map((t) => [t.series.part, t.series.of])).toEqual([[1, 2], [2, 2]]);
    expect(ts[0].series.id).toBe(ts[1].series.id);
  });
});
