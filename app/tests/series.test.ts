import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { extractTopicBlocks, type Block } from '../src/lib/topics/extract';
import { buildResendPrompt } from '../src/lib/topics/fixPrompt';
import { addBlocks, partStates, replacePart, seriesOf, seriesStepFor, seriesTitle, type SeriesDraft, type SeriesStep } from '../src/lib/topics/series';
import { makeTopic } from './helpers/topics';

type Obj = Record<string, unknown>;
/** A raw series part as a model writes it: no ids, `n` auto exercises from index `from`. */
function part(p: number, of: number, opts: { n?: number; from?: number; title?: string; continues?: boolean; noSeries?: boolean } = {}): Obj {
  const n = opts.n ?? 10;
  const t = makeTopic({ autoCount: n + (opts.from ?? 0), openCount: 0, title: opts.title ?? `Solar system ${p}: part` });
  const o: Obj = { ...t, exercises: t.exercises.slice(opts.from ?? 0) };
  delete (o.meta as Obj).id;
  if (!opts.noSeries) o.series = { part: p, of };
  if (opts.continues) o.continues = true;
  return o;
}
const ok = (...values: Obj[]): Block[] => values.map((value) => ({ ok: true, value }));
const data = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const draftOf = (s: SeriesStep): SeriesDraft => s.draft;
const states = (s: SeriesStep) => partStates(s.draft).map((x) => [x.part, x.status]);

describe('seriesOf', () => {
  test('part and of > 1', () => {
    expect(seriesOf(part(1, 2))).toEqual({ part: 1, of: 2 });
    expect(seriesOf({ series: { part: 1, of: 1 } })).toBeNull();
    expect(seriesOf({})).toBeNull();
    expect(seriesOf({ series: { part: 0, of: 2 } })).toBeNull();
  });
});

describe('addBlocks', () => {
  test('one part of 2 starts collecting', () => {
    const s = addBlocks(ok(part(1, 2)), null);
    expect(s.kind).toBe('collecting');
    expect(states(s)).toEqual([[1, 'ok'], [2, 'waiting']]);
  });

  test('both parts in one paste complete at once', () => {
    const s = addBlocks(extractTopicBlocks(data('series-solar-reply.md')), null);
    expect(s.kind).toBe('complete');
    if (s.kind !== 'complete') return;
    expect(s.parts.map((p) => p.topic.series?.part)).toEqual([1, 2]);
  });

  test('parts in any order', () => {
    const s1 = addBlocks(ok(part(2, 2)), null);
    const s = addBlocks(ok(part(1, 2)), draftOf(s1));
    expect(s.kind).toBe('complete');
    if (s.kind === 'complete') expect(s.parts[0].topic.series?.part).toBe(1);
  });

  test('a part with errors stays as problems with its own fix prompt', () => {
    const s = addBlocks(extractTopicBlocks(data('series-three-part2-broken.md')), null);
    expect(s.kind).toBe('collecting');
    const st = partStates(s.draft);
    expect(st.map((x) => x.status)).toEqual(['ok', 'problems', 'ok']);
    const p2 = st[1];
    if (p2.status !== 'problems') throw new Error('expected problems');
    expect(p2.errors.some((e) => e.exerciseId)).toBe(true);
    expect(p2.fixPrompt).toContain('Problems:');
  });

  test('pasting a fixed part replaces a part with problems without asking', () => {
    const broken = part(2, 2);
    (broken.exercises as Obj[])[0].lesson = 'nope';
    const s1 = addBlocks(ok(part(1, 2), broken), null);
    expect(states(s1)).toEqual([[1, 'ok'], [2, 'problems']]);
    const s = addBlocks(ok(part(2, 2)), draftOf(s1));
    expect(s.kind).toBe('complete');
  });

  test('the same good part again asks, replacePart replaces it', () => {
    const s1 = addBlocks(ok(part(1, 3)), null);
    const again = part(1, 3, { title: 'Solar system 1: again' });
    const s = addBlocks(ok(again), draftOf(s1));
    expect(s.kind).toBe('collecting');
    if (s.kind !== 'collecting') return;
    expect(s.ask?.part).toBe(1);
    const r = replacePart(s.draft, 1, s.ask!.block);
    const p1 = partStates(r.draft)[0];
    expect(p1.status === 'ok' && p1.title).toBe('Solar system 1: again');
  });

  test('different of is refused with a note', () => {
    const s1 = addBlocks(ok(part(1, 2)), null);
    const s = addBlocks(ok(part(2, 4)), draftOf(s1));
    expect(s.kind).toBe('collecting');
    if (s.kind !== 'collecting') return;
    expect(s.notes).toEqual(['This part says “of 4”, the series has 2 parts.']);
    expect(Object.keys(s.draft.parts)).toEqual(['1']);
  });

  test('part out of range is refused', () => {
    const s1 = addBlocks(ok(part(1, 2)), null);
    const s = addBlocks(ok(part(3, 2)), draftOf(s1));
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.notes).toEqual(["Part 3 doesn't fit a series of 2 parts."]);
    expect(Object.keys(s.draft.parts)).toEqual(['1']);
  });

  test('continues inside a part', () => {
    const s1 = addBlocks(ok(part(1, 2)), null);
    const s2 = addBlocks(ok(part(2, 2, { n: 5, continues: true })), draftOf(s1));
    expect(states(s2)).toEqual([[1, 'ok'], [2, 'arriving']]);
    const arriving = partStates(s2.draft)[1];
    expect(arriving.status === 'arriving' && arriving.replies).toBe(1);
    const s = addBlocks(ok(part(2, 2, { n: 5, from: 5, noSeries: true })), draftOf(s2));
    expect(s.kind).toBe('complete');
    if (s.kind === 'complete') expect(s.parts[1].topic.exercises).toHaveLength(10);
  });

  test('a restarted part replaces the arriving one', () => {
    const s1 = addBlocks(ok(part(1, 2), part(2, 2, { n: 5, continues: true })), null);
    const s = addBlocks(ok(part(2, 2, { n: 4, continues: true })), draftOf(s1));
    expect(s.draft.partial?.replies).toBe(1);
    expect((s.draft.partial?.topic.exercises as unknown[]).length).toBe(4);
  });

  test('a single topic mid-series', () => {
    const s1 = addBlocks(ok(part(1, 2)), null);
    const s = addBlocks(ok(part(1, 2, { noSeries: true, title: 'Other' })), draftOf(s1));
    expect(s.kind).toBe('single');
  });

  test('a cut-off block mid-series asks to resend', () => {
    const s1 = addBlocks(ok(part(1, 3)), null);
    const s = addBlocks([{ ok: false, error: 'Not valid JSON', cutOff: true, raw: '{' }], draftOf(s1));
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.resend).toEqual({ part: 2, prompt: buildResendPrompt() });
    expect(Object.keys(s.draft.parts)).toEqual(['1']);
  });

  test('mixed paste keeps the good blocks', () => {
    const s = addBlocks(ok(part(1, 2), part(2, 4)), null);
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(states(s)).toEqual([[1, 'ok'], [2, 'waiting']]);
    expect(s.notes).toHaveLength(1);
  });
});

describe('seriesTitle', () => {
  test('shared start of the part titles', () => {
    expect(seriesTitle(['Solar system 1: the planets', 'Solar system 2: the Sun'])).toBe('Solar system');
  });
  test('a shared start under 3 characters falls back to part 1', () => {
    expect(seriesTitle(['Ab 1', 'Ab 2'])).toBe('Ab 1');
  });
  test('one title', () => {
    expect(seriesTitle(['Only'])).toBe('Only');
  });
});

describe('review fixes', () => {
  test('a single topic inside a multi-block paste becomes a note; the parts stay', () => {
    const s = addBlocks(ok(part(1, 2), part(1, 2, { noSeries: true, title: 'Lone' }), part(2, 2)), null);
    expect(s.kind).toBe('collecting');
    if (s.kind !== 'collecting') return;
    expect(states(s)).toEqual([[1, 'ok'], [2, 'ok']]);
    expect(s.notes).toEqual(['Block 2: This is a single topic, not a part of this series.']);
  });

  test('an out-of-range first block leaves no draft', () => {
    const s = addBlocks(ok(part(4, 3), part(1, 2)), null);
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.draft.of).toBe(2);
    expect(s.notes).toHaveLength(1);
  });

  test('part 0 mid-series is a part that doesn\'t fit, not a single topic', () => {
    const s1 = addBlocks(ok(part(1, 2)), null);
    const zero = part(1, 2);
    zero.series = { part: 0, of: 2 };
    const s = addBlocks(ok(zero), draftOf(s1));
    if (s.kind !== 'collecting') throw new Error(`expected collecting, got ${s.kind}`);
    expect(s.notes).toEqual(["Part 0 doesn't fit a series of 2 parts."]);
    expect(Object.keys(s.draft.parts)).toEqual(['1']);
  });

  test('a negative part among good parts gets the same note', () => {
    const neg = part(1, 2);
    neg.series = { part: -1, of: 2 };
    const s = addBlocks(ok(part(1, 2), neg), null);
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.notes).toEqual(["Block 2: Part -1 doesn't fit a series of 2 parts."]);
  });

  test('seriesStepFor gives the preview for a complete draft', () => {
    const s = addBlocks(ok(part(1, 2), part(2, 2)), null);
    expect(seriesStepFor(s.draft).kind).toBe('complete');
    expect(seriesStepFor(addBlocks(ok(part(1, 2)), null).draft).kind).toBe('collecting');
  });
});

describe('series fixes', () => {
  const arriving = () => addBlocks(ok(part(1, 2), part(2, 2, { n: 5, continues: true })), null);

  test('a block with another title while a part arrives is a single topic, not that part', () => {
    const s = addBlocks(ok(part(2, 2, { n: 5, noSeries: true, title: 'Unrelated' })), draftOf(arriving()));
    expect(s.kind).toBe('single');
    expect(s.draft.partial?.replies).toBe(1);
  });

  test('the same title, any case, with no series continues the part', () => {
    const s = addBlocks(ok(part(2, 2, { n: 5, from: 5, noSeries: true, title: 'SOLAR SYSTEM 2: PART' })), draftOf(arriving()));
    expect(s.kind).toBe('complete');
  });

  test('a restart without series keeps the part\'s series', () => {
    const s = addBlocks(ok(part(2, 2, { n: 4, noSeries: true })), draftOf(arriving()));
    expect(s.kind).toBe('complete');
    if (s.kind === 'complete') expect(s.parts[1].topic.series).toMatchObject({ part: 2, of: 2 });
  });

  test('a part\'s fix prompt names the part', () => {
    const bad = part(2, 3, { title: 'Moons' });
    (bad.exercises as Obj[])[0].lesson = 'nope';
    const s = addBlocks(ok(part(1, 3), bad), null);
    const st = partStates(s.draft)[1];
    if (st.status !== 'problems') throw new Error('expected problems');
    expect(st.fixPrompt).toMatch(/^Part 2 of 3 \(“Moons”\) has problems\. .*send the whole corrected part 2 again/);
  });

  test('a broken block names the part written in it', () => {
    const s1 = addBlocks(ok(part(1, 3)), null);
    const raw = '{ "series": { "part": 3, "of": 3 }, "exercises": [ {';
    const s = addBlocks([{ ok: false, error: 'Not valid JSON', cutOff: true, raw }], draftOf(s1));
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.resend?.part).toBe(3);
  });

  test('with no part in it, a broken block is the arriving part', () => {
    const s1 = addBlocks(ok(part(1, 3), part(3, 3, { n: 5, continues: true })), null);
    const s = addBlocks([{ ok: false, error: 'Not valid JSON', cutOff: true, raw: '{ "exercises": [' }], draftOf(s1));
    if (s.kind !== 'collecting') throw new Error('expected collecting');
    expect(s.resend?.part).toBe(3);
  });
});

test('review: a continuation with a broken series (no of) still continues the arriving part', () => {
  const s1 = addBlocks(ok(part(1, 2), part(2, 2, { n: 5, continues: true })), null);
  const next = part(2, 2, { n: 5, from: 5, noSeries: true });
  next.series = { part: 2 };
  expect(addBlocks(ok(next), draftOf(s1)).kind).toBe('complete');
});
