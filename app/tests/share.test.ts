import { describe, expect, test } from 'vitest';
import { encodeJson } from '../src/lib/topics/encode';
import { sha256Hex } from '../src/lib/topics/hash';
import { previewFacts } from '../src/lib/topics/saveTopic';
import type { Topic } from '../src/lib/topics/schema';
import * as shareMod from '../src/lib/topics/share';
import { DAMAGED, TOO_NEW, decodeShare, readTopicText, shareIdOf, shareText } from '../src/lib/topics/share';
import { makeTopic } from './helpers/topics';
import { HEADER_KEYS, part } from './helpers/share';

const parse = async (topics: Topic[], kind: 'topic' | 'series' = 'topic') => JSON.parse(await shareText(topics, kind));

/** A share object whose data holds `topics` as given, with a matching hash. */
async function forged(topics: unknown[], kind: 'topic' | 'series') {
  const data = encodeJson(topics);
  return { format: 'moyus-desk/share', version: 1, kind, shareId: 'x', hash: await sha256Hex(data), data };
}

describe('share format', () => {
  test('round trip keeps the topic', async () => {
    const t = makeTopic({ id: 'abc' });
    expect(await decodeShare(await parse([t]))).toEqual({ ok: true, kind: 'topic', topics: [t] });
  });

  test('non-ASCII survives', async () => {
    const t = makeTopic({ id: 'vn', title: 'Tiếng Việt 🐟' });
    (t.exercises[0] as { explanation: string }).explanation = 'phở và bánh mì';
    const r = await decodeShare(await parse([t]));
    expect(r.ok && r.topics[0]).toEqual(t);
  });

  test('header has only catalog keys', async () => {
    const t = makeTopic({ id: 'abc', openCount: 1 });
    t.meta = { ...t.meta, author: 'Jane Doe', createdWith: 'Claude', tags: ['x'], date: '2026-12-07', sources: ['Book ch. 3'], level: 'B1' };
    const f = await parse([t]);
    for (const k of Object.keys(f)) expect(HEADER_KEYS).toContain(k);
    expect(f).not.toHaveProperty('author');
    expect(JSON.stringify(f)).not.toContain('Jane Doe');
    expect(f.counts).toEqual(Object.fromEntries(previewFacts(t).counts));
    expect(f.offline).toBe(false);
    expect(f.sources).toEqual(['Book ch. 3']);
    expect(f.shareId).toBe('abc');
    expect(f.kind).toBe('topic');
    expect(f).not.toHaveProperty('parts');
  });

  test('answers are not readable in the file', async () => {
    const text = await shareText([makeTopic({ id: 'a' })], 'topic');
    expect(text).not.toContain('Because 0');
    expect(text).not.toContain('Secret summary');
    expect(text).not.toContain('Auto 0 variant');
  });

  test('a changed data string is damaged', async () => {
    const f = await parse([makeTopic({ id: 'a' })]);
    const i = 10;
    const swapped = f.data[i] === 'A' ? 'B' : 'A';
    expect(await decodeShare({ ...f, data: f.data.slice(0, i) + swapped + f.data.slice(i + 1) })).toEqual({ ok: false, error: DAMAGED });
  });

  test('a changed hash is damaged', async () => {
    const f = await parse([makeTopic({ id: 'a' })]);
    expect(await decodeShare({ ...f, hash: '0'.repeat(64) })).toEqual({ ok: false, error: DAMAGED });
  });

  test('data that is not base64 JSON is damaged', async () => {
    const data = '%%%';
    expect(await decodeShare({ format: 'moyus-desk/share', version: 1, kind: 'topic', hash: await sha256Hex(data), data })).toEqual({ ok: false, error: DAMAGED });
  });

  test('version 2 is too new', async () => {
    const f = await parse([makeTopic({ id: 'a' })]);
    expect(await decodeShare({ ...f, version: 2 })).toEqual({ ok: false, error: TOO_NEW });
  });

  test.each([undefined, 0, '1', '2', 1.5, null])('version %s is damaged, not too new', async (version) => {
    const f = await parse([makeTopic({ id: 'a' })]);
    const r = await decodeShare({ ...f, version });
    expect(r).toEqual({ ok: false, error: version === 1.5 ? TOO_NEW : DAMAGED });
  });

  test('a topic that fails validation is refused with its first error', async () => {
    const bad = { ...makeTopic({ id: 'a' }), exercises: [] };
    const r = await decodeShare(await forged([bad], 'topic'));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).not.toBe(DAMAGED);
  });

  test('series file', async () => {
    const parts = [part(1, 3), part(2, 3), part(3, 3)];
    const f = await parse(parts, 'series');
    expect(f.kind).toBe('series');
    expect(f.shareId).toBe('S1');
    expect(f.title).toBe('Part 1');
    expect(f.parts.map((p: { part: number; title: string }) => [p.part, p.title])).toEqual([[1, 'Part 1'], [2, 'Part 2'], [3, 'Part 3']]);
    expect(await decodeShare(f)).toEqual({ ok: true, kind: 'series', topics: parts });
  });

  test('a series with a part missing is damaged', async () => {
    expect(await decodeShare(await forged([part(1, 3), part(3, 3)], 'series'))).toEqual({ ok: false, error: DAMAGED });
  });

  test('a series with two series ids is damaged', async () => {
    expect(await decodeShare(await forged([part(1, 2), part(2, 2, 'S2')], 'series'))).toEqual({ ok: false, error: DAMAGED });
  });
});

describe('shareIdOf', () => {
  test('topic id, series id', async () => {
    expect(await shareIdOf([makeTopic({ id: 'abc' })])).toBe('abc');
    expect(await shareIdOf([part(1, 2), part(2, 2)])).toBe('S1');
  });

  test('a topic with no id gets one from its content', async () => {
    const a = makeTopic();
    const id = await shareIdOf([a]);
    expect(id).toMatch(/^c-[0-9a-f]{32}$/);
    expect(await shareIdOf([makeTopic()])).toBe(id);
    const b = makeTopic();
    (b.exercises[0] as { prompt: string }).prompt = 'Changed';
    expect(await shareIdOf([b])).not.toBe(id);
  });
});

describe('readTopicText', () => {
  test('plain JSON', async () => {
    const t = makeTopic({ id: 'p' });
    expect((await readTopicText(JSON.stringify(t))).topic).toEqual(t);
  });

  test('a one-topic share file', async () => {
    const t = makeTopic({ id: 'p' });
    expect((await readTopicText('﻿' + (await shareText([t], 'topic')))).topic).toEqual(t);
  });

  test('a share file with several topics', async () => {
    const v = await readTopicText(await shareText([part(1, 2), part(2, 2)], 'series'));
    expect(v.topic).toBeNull();
    expect(v.errors).toEqual([{ message: 'A whole series: add it with Import ▸ Open file…' }]);
  });

  test('a damaged share file', async () => {
    const f = await parse([makeTopic({ id: 'a' })]);
    const v = await readTopicText(JSON.stringify({ ...f, hash: 'x' }));
    expect(v).toEqual({ topic: null, errors: [{ message: DAMAGED }], warnings: [] });
  });
});

describe('dedupe', () => {
  const { matchShare, sharedForSave, planSharedSave, planReplace, localTopics } = shareMod;
  const local = (name: string, topic: Topic) => ({ name, topic });
  const changed = (t: Topic): Topic => ({ ...t, exercises: t.exercises.map((e, i) => (i === 0 ? { ...e, prompt: 'Changed' } : e)) });
  let n = 0;
  const seq = () => `new-${++n}`;

  test('same id, same content: same', async () => {
    const t = makeTopic({ id: 'a' });
    expect(await matchShare([t], 'topic', [local('A.json', t)])).toEqual({ kind: 'same' });
  });

  test('same id, an exercise changed: version', async () => {
    const t = makeTopic({ id: 'a' });
    const l = local('A.json', changed(t));
    expect(await matchShare([t], 'topic', [l])).toEqual({ kind: 'version', local: [l] });
  });

  test('same id, other session: version', async () => {
    const t = makeTopic({ id: 'a' });
    const l = local('A.json', { ...t, session: { exercisesPerCycle: 20, passScore: 0.8 } });
    expect((await matchShare([t], 'topic', [l])).kind).toBe('version');
  });

  test('no id match, same content with another session: same', async () => {
    const t = makeTopic({ id: 'a' });
    const l = local('B.json', { ...t, meta: { ...t.meta, id: 'other' }, session: { exercisesPerCycle: 20, passScore: 0.8 } });
    expect(await matchShare([t], 'topic', [l])).toEqual({ kind: 'same' });
  });

  test('no match: none', async () => {
    expect(await matchShare([makeTopic({ id: 'a' })], 'topic', [local('B.json', changed(makeTopic({ id: 'b' })))])).toEqual({ kind: 'none' });
  });

  test('series: 3 incoming parts against 2 local: version', async () => {
    const incoming = [part(1, 3), part(2, 3), part(3, 3)];
    const ls = [local('P1.json', part(1, 3)), local('P2.json', part(2, 3))];
    expect(await matchShare(incoming, 'series', ls)).toEqual({ kind: 'version', local: ls });
  });

  test('series: mixed .json and .moyu parts match as one series', async () => {
    const incoming = [part(1, 2), part(2, 2)];
    const ls = [local('P1.json', part(1, 2)), local('P2.moyu', part(2, 2))];
    expect(await matchShare(incoming, 'series', ls)).toEqual({ kind: 'same' });
  });

  test('localTopics reads plain and share files, skips broken ones', async () => {
    const a = makeTopic({ id: 'a' });
    const b = makeTopic({ id: 'b' });
    const got = await localTopics([
      { name: 'a.json', text: JSON.stringify(a) },
      { name: 'b.moyu', text: await shareText([b], 'topic') },
      { name: 'c.json', text: '{' },
      { name: 'd.json', text: null, error: 'x' },
    ]);
    expect(got).toEqual([local('a.json', a), local('b.moyu', b)]);
  });

  test('sharedForSave new keeps ids', () => {
    const ts = [part(1, 2), part(2, 2)];
    const out = sharedForSave(ts, [], 'new', seq);
    expect(out.map((t) => [t.meta.id, t.series?.id])).toEqual([['t1', 'S1'], ['t2', 'S1']]);
  });

  test('sharedForSave new: a clashing meta.id is replaced, others kept', () => {
    const ts = [part(1, 2), part(2, 2)];
    const out = sharedForSave(ts, [local('x.json', makeTopic({ id: 't2' }))], 'new', seq);
    expect(out[0].meta.id).toBe('t1');
    expect(out[1].meta.id).toMatch(/^new-/);
    expect(out[1].series?.id).toBe('S1');
  });

  test('sharedForSave new: a clashing series id gives every part one fresh series id', () => {
    const ts = [part(1, 2), part(2, 2)];
    const out = sharedForSave(ts, [local('x.json', part(1, 5, 'S1', 'Other'))], 'new', seq);
    expect(out[0].series?.id).toMatch(/^new-/);
    expect(out[1].series?.id).toBe(out[0].series?.id);
  });

  test('sharedForSave keep-both: all fresh ids, one series id', () => {
    const out = sharedForSave([part(1, 2), part(2, 2)], [], 'keep-both', seq);
    expect(out.every((t) => t.meta.id?.startsWith('new-'))).toBe(true);
    expect(new Set(out.map((t) => t.meta.id)).size).toBe(2);
    expect(out[0].series?.id).toMatch(/^new-/);
    expect(out[1].series?.id).toBe(out[0].series?.id);
  });

  test('sharedForSave gives a missing meta.id one', () => {
    const out = sharedForSave([makeTopic()], [], 'new', seq);
    expect(out[0].meta.id).toMatch(/^new-/);
  });

  test('planSharedSave: .moyu names, unique, text decodes back', async () => {
    const t = makeTopic({ id: 'a', title: 'Solar' });
    const [f] = await planSharedSave([t], ['Solar.moyu']);
    expect(f.name).toBe('Solar -2.moyu');
    expect((await readTopicText(f.text)).topic).toEqual(t);
    const [r] = await planSharedSave([t], ['Solar.moyu'], 'Old.json');
    expect(r.name).toBe('Old.json');
  });

  test('planSharedSave: series parts get distinct names', async () => {
    const files = await planSharedSave([part(1, 2, 'S1', 'Same'), part(2, 2, 'S1', 'Same')], []);
    expect(files.map((f) => f.name)).toEqual(['Same.moyu', 'Same -2.moyu']);
  });

  test('planReplace topic writes to the old file name', async () => {
    const t = makeTopic({ id: 'a' });
    const p = await planReplace([t], 'topic', [local('Old name.json', changed(t))], ['Old name.json']);
    expect(p.deletes).toEqual([]);
    expect(p.writes.map((w) => w.name)).toEqual(['Old name.json']);
    expect((await readTopicText(p.writes[0].text)).topic).toEqual(t);
  });

  test('planReplace series 3 → 2 parts deletes part 3', async () => {
    const ls = [local('P1.json', part(1, 3)), local('P2.moyu', part(2, 3)), local('P3.moyu', part(3, 3))];
    const p = await planReplace([part(1, 2), part(2, 2)], 'series', ls, ls.map((l) => l.name));
    expect(p.writes.map((w) => w.name)).toEqual(['P1.json', 'P2.moyu']);
    expect(p.deletes).toEqual(['P3.moyu']);
  });

  test('planReplace series 2 → 3 parts adds part 3', async () => {
    const ls = [local('P1.json', part(1, 2)), local('P2.json', part(2, 2))];
    const p = await planReplace([part(1, 3), part(2, 3), part(3, 3, 'S1', 'Third')], 'series', ls, ls.map((l) => l.name));
    expect(p.writes.map((w) => w.name)).toEqual(['P1.json', 'P2.json', 'Third.moyu']);
    expect(p.deletes).toEqual([]);
  });
});

describe('buildExport', () => {
  const { buildExport } = shareMod;
  test('a topic file → one topic', async () => {
    const t = makeTopic({ id: 'a', title: 'Solar' });
    const r = await buildExport({ kind: 'share', source: 'Solar.json' }, [{ name: 'Solar.json', text: JSON.stringify(t) }]);
    expect(r.ok && r.defaultName).toBe('Solar.moyu');
    expect(r.ok && (await decodeShare(JSON.parse(r.text)))).toEqual({ ok: true, kind: 'topic', topics: [t] });
  });

  test('a series from mixed .json and .moyu files → one file with every part', async () => {
    const parts = [part(1, 3, 'S1', 'Sun'), part(2, 3), part(3, 3)];
    const files = [
      { name: 'b.moyu', text: await shareText([parts[1]], 'topic') },
      { name: 'a.json', text: JSON.stringify(parts[0]) },
      { name: 'c.json', text: JSON.stringify(parts[2]) },
      { name: 'other.json', text: JSON.stringify(makeTopic({ id: 'z' })) },
    ];
    const r = await buildExport({ kind: 'share-series', id: 'S1' }, files);
    expect(r.ok && r.defaultName).toBe('Sun.moyu');
    expect(r.ok && (await decodeShare(JSON.parse(r.text)))).toEqual({ ok: true, kind: 'series', topics: parts });
  });

  test('a series with a missing part is refused', async () => {
    const files = [{ name: 'a.json', text: JSON.stringify(part(1, 3)) }, { name: 'c.json', text: JSON.stringify(part(3, 3)) }];
    expect(await buildExport({ kind: 'share-series', id: 'S1' }, files)).toEqual({ ok: false, error: "Part 2's file is missing or has errors" });
  });

  test('a broken file is refused', async () => {
    expect(await buildExport({ kind: 'share', source: 'x.json' }, [{ name: 'x.json', text: '{' }])).toEqual({ ok: false, error: 'x.json has errors; fix it before sharing.' });
  });
});
