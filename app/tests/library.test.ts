import { describe, expect, test } from 'vitest';
import { sha256Hex } from '../src/lib/topics/hash';
import { libraryRows } from './helpers/library';
import { buildLibrary as buildEntries, studyRefusal, toCandidate, type Candidate, type LibraryEntry, type SeriesGroup } from '../src/lib/topics/library';
import { encodeTopic } from '../src/lib/topics/encode';
import type { StoredTopic } from '../src/lib/study/repo';
import { makeTopic } from './helpers/topics';

import { SAMPLES, SOLAR_SERIES_ID } from '../src/lib/topics/samples';
const text = (o: object) => JSON.stringify(o);
/** Old tests read flat rows. */
const buildLibrary = (i: Parameters<typeof buildEntries>[0]) => libraryRows(buildEntries(i));
const autoTopic = (title = 'Auto') => makeTopic({ autoCount: 3, openCount: 0, title });
const stored = (source: string, extra: Partial<StoredTopic> = {}): StoredTopic => ({
  id: `id-${source}`, source, title: `Stored ${source}`, status: 'in_progress', fileHash: 'old',
  json: encodeTopic(autoTopic(`Stored ${source}`)), ...extra,
});
const build = async (o: { builtins?: Candidate[]; files?: Candidate[]; stored?: StoredTopic[]; activeTopicId?: string | null }) =>
  buildLibrary({ builtins: o.builtins ?? [], files: o.files ?? [], stored: o.stored ?? [], activeTopicId: o.activeTopicId ?? null });

describe('buildLibrary', () => {
  test('builtins, then files by name, then removed topics', async () => {
    const rows = await build({
      builtins: [await toCandidate('builtin:b', { text: text(autoTopic('B')) })],
      files: [await toCandidate('a.json', { text: text(autoTopic('A')) }), await toCandidate('c.json', { text: text(autoTopic('C')) })],
      stored: [stored('gone.json')],
    });
    expect(rows.map((r) => [r.source, r.kind])).toEqual([
      ['builtin:b', 'builtin'], ['a.json', 'file'], ['c.json', 'file'], ['gone.json', 'removed'],
    ]);
    expect(rows[3]).toMatchObject({ note: 'File removed', canStudy: true, title: 'Stored gone.json', status: 'in_progress' });
  });

  test('a broken file is listed with its error under its file name', async () => {
    const [row] = await build({ files: [await toCandidate('bad.json', { text: '{' })] });
    expect(row.title).toBe('bad.json');
    expect(row.errors).toHaveLength(1);
    expect(row.canStudy).toBe(false);
  });

  test('more than 5 errors are cut with a count', async () => {
    const t = JSON.parse(text(autoTopic('Many')));
    for (let i = 0; i < 7; i++) t.exercises.push({ ...t.exercises[0], lesson: `missing-${i}`, id: `x${i}` });
    const [row] = await build({ files: [await toCandidate('many.json', { text: text(t) })] });
    expect(row.title).toBe('Many');
    expect(row.errors).toHaveLength(5);
    expect(row.moreErrors).toBe(2);
  });

  test('a read error from Rust shows on the row', async () => {
    const [row] = await build({ files: [await toCandidate('big.json', { error: 'File is larger than 2 MB' })] });
    expect(row.errors).toEqual(['File is larger than 2 MB']);
    expect(row.canStudy).toBe(false);
  });

  test('only open exercises cannot be studied', async () => {
    const [row] = await build({ files: [await toCandidate('o.json', { text: text(makeTopic({ autoCount: 0, openCount: 2 })) })] });
    expect(row).toMatchObject({ canStudy: false, reason: 'Only open exercises; connect a provider to study it', openCount: 2, autoCount: 0, openLeftOut: 2 });
  });

  test('with a provider, open-only topics can be studied and nothing is left out', async () => {
    const files = [await toCandidate('o.json', { text: text(makeTopic({ autoCount: 0, openCount: 2 })) })];
    const [row] = await buildLibrary({ builtins: [], files, stored: [], activeTopicId: null, hasProvider: true });
    expect(row).toMatchObject({ canStudy: true, reason: null, openLeftOut: 0 });
  });

  test('mixed topic without a provider: open ones left out', async () => {
    const [row] = await build({ files: [await toCandidate('m.json', { text: text(makeTopic({ autoCount: 4, openCount: 1 })) })] });
    expect(row.openLeftOut).toBe(1);
  });

  test('mixed topic counts and offline flag', async () => {
    const [row] = await build({ files: [await toCandidate('m.json', { text: text(makeTopic({ autoCount: 4, openCount: 1 })) })] });
    expect(row).toMatchObject({ autoCount: 4, openCount: 1, offline: false, canStudy: true, status: 'new' });
    const [auto] = await build({ files: [await toCandidate('a.json', { text: text(autoTopic()) })] });
    expect(auto.offline).toBe(true);
  });

  test('a changed file that still validates gets a note', async () => {
    const [row] = await build({ files: [await toCandidate('a.json', { text: text(autoTopic('A2')) })], stored: [stored('a.json')] });
    expect(row.note).toBe('File changed; used from the next cycle');
    expect(row.kind).toBe('file');
  });

  test('a stored topic whose file is now broken still plays from the saved copy', async () => {
    const [row] = await build({ files: [await toCandidate('a.json', { text: '{' })], stored: [stored('a.json')] });
    expect(row.errors).toHaveLength(1);
    expect(row.canStudy).toBe(true);
    expect(row.note).toBe('File has errors; the saved copy is used');
    expect(row.title).toBe('Stored a.json');
  });

  test('the active topic is tagged and has no Study button', async () => {
    const [row] = await buildLibrary({
      builtins: [], files: [await toCandidate('a.json', { text: text(autoTopic()) })], stored: [stored('a.json')], activeTopicId: 'id-a.json', openCycles: new Set(['id-a.json']),
    });
    expect(row).toMatchObject({ active: true, canStudy: false });
  });

  test('an active topic left with no round (reset, then the draw failed) can be studied again', async () => {
    const input = { builtins: [], files: [await toCandidate('a.json', { text: text(autoTopic()) })], stored: [stored('a.json', { status: 'new' })], activeTopicId: 'id-a.json' };
    expect((await buildLibrary({ ...input, openCycles: new Set() }))[0]).toMatchObject({ active: true, canStudy: true, studyLabel: 'Study this' });
    expect((await buildLibrary({ ...input, openCycles: new Set(['id-a.json']) }))[0].canStudy).toBe(false);
  });

  test('a completed active topic offers Replay', async () => {
    const [row] = await build({
      files: [await toCandidate('a.json', { text: text(autoTopic()) })],
      stored: [stored('a.json', { status: 'completed' })],
      activeTopicId: 'id-a.json',
    });
    expect(row).toMatchObject({ canStudy: true, studyLabel: 'Replay' });
  });

  test('an exam in progress blocks every Study button', async () => {
    const rows = await buildLibrary({
      builtins: [await toCandidate('builtin:b', { text: text(autoTopic('B')) })],
      files: [await toCandidate('a.json', { text: text(autoTopic()) })],
      stored: [stored('a.json', { status: 'completed' })],
      activeTopicId: null,
      exams: new Map(),
      examRunning: true,
    });
    expect(rows.every((r) => !r.canStudy && r.reason === 'Exam in progress')).toBe(true);
  });

  test('the active topic can be unloaded, not during an exam', async () => {
    const input = { builtins: [], files: [await toCandidate('a.json', { text: text(autoTopic()) })], stored: [stored('a.json')], activeTopicId: 'id-a.json' };
    expect((await buildLibrary(input))[0].canUnload).toBe(true);
    expect((await buildLibrary({ ...input, activeTopicId: null }))[0].canUnload).toBe(false);
    expect((await buildLibrary({ ...input, examRunning: true }))[0].canUnload).toBe(false);
  });

  test('a topic with an open round can be reset; none without one or during an exam', async () => {
    const input = {
      builtins: [],
      files: [await toCandidate('a.json', { text: text(autoTopic()) }), await toCandidate('b.json', { text: text(autoTopic()) })],
      stored: [stored('a.json'), stored('b.json', { status: 'completed' })],
      activeTopicId: null,
      openCycles: new Set(['id-a.json']),
    };
    expect((await buildLibrary(input)).map((r) => r.canReset)).toEqual([true, false]);
    expect((await buildLibrary({ ...input, examRunning: true })).map((r) => r.canReset)).toEqual([false, false]);
    expect((await buildLibrary({ ...input, openCycles: undefined })).map((r) => r.canReset)).toEqual([false, false]);
  });

  test('only a File removed topic can be removed, not during an exam', async () => {
    const input = {
      builtins: [],
      files: [await toCandidate('a.json', { text: text(autoTopic()) })],
      stored: [stored('a.json'), stored('gone.json')],
      activeTopicId: null,
    };
    expect((await buildLibrary(input)).map((r) => [r.source, r.canRemove])).toEqual([['a.json', false], ['gone.json', true]]);
    expect((await buildLibrary({ ...input, examRunning: true })).map((r) => r.canRemove)).toEqual([false, false]);
  });

  test('results state per stored topic', async () => {
    const rows = await buildLibrary({
      builtins: [],
      files: [await toCandidate('a.json', { text: text(autoTopic()) }), await toCandidate('b.json', { text: text(autoTopic()) })],
      stored: [stored('a.json'), stored('b.json')],
      activeTopicId: null,
      exams: new Map([['id-a.json', { any: true, unseen: true }], ['id-b.json', { any: true, unseen: false }]]),
      examRunning: false,
    });
    expect(rows.map((r) => r.results)).toEqual(['new', 'seen']);
    expect(rows[0].studyLabel).toBe('Study this');
  });

  test('a retake topic with a changed file says it is used once passed', async () => {
    const [row] = await build({ files: [await toCandidate('a.json', { text: text(autoTopic('A2')) })], stored: [stored('a.json', { status: 'retake' })] });
    expect(row.note).toBe('File changed; used once the topic is passed');
    expect(row.results).toBe('none');
  });

  test('unchanged stored file has no note', async () => {
    const t = text(autoTopic());
    const [row] = await build({ files: [await toCandidate('a.json', { text: t })], stored: [stored('a.json', { fileHash: await sha256Hex(t) })] });
    expect(row.note).toBeNull();
  });
});

describe('sha256Hex', () => {
  test('known vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('series groups', () => {
  /** A part file of series `sid`; `extra` adjusts the topic (open-only, of). */
  const partTopic = (p: number, of: number, sid: string | undefined = 's1', o: { open?: boolean } = {}) => ({
    ...makeTopic({ autoCount: o.open ? 0 : 3, openCount: o.open ? 2 : 0, title: `Solar system ${p}: part` }),
    series: { ...(sid ? { id: sid } : {}), part: p, of },
  });
  const partFile = (p: number, of = 2, sid?: string, o: { open?: boolean } = {}) => toCandidate(`part${p}.json`, { text: text(partTopic(p, of, sid ?? 's1', o)) });
  const storedPart = (p: number, of = 2, extra: Partial<StoredTopic> = {}): StoredTopic => ({
    id: `id-part${p}.json`, source: `part${p}.json`, title: `Solar system ${p}: part`, status: 'in_progress', fileHash: 'x',
    json: encodeTopic(partTopic(p, of)), ...extra,
  });
  const groups = (e: LibraryEntry[]) => e.filter((x): x is SeriesGroup => x.kind === 'series');
  const partRow = (g: SeriesGroup, p: number) => {
    const x = g.parts.find((q) => q.kind === 'part' && q.row.part === p);
    return x && x.kind === 'part' ? x.row : undefined;
  };
  const entries = (i: { files: Candidate[]; stored?: StoredTopic[]; passed?: Set<string>; hasProvider?: boolean; activeTopicId?: string | null }) =>
    buildEntries({ builtins: [], stored: [], activeTopicId: null, ...i });

  test('built-in series parts group into one series card with the unlock rule', async () => {
    const solar = await Promise.all(SAMPLES.filter((x) => x.name.startsWith('solar-system-')).map((x) => toCandidate(`builtin:${x.name}`, { text: x.text })));
    const stored1: StoredTopic = { id: 'id-s1', source: 'builtin:solar-system-1', title: 'The Solar System 1: the planets', status: 'in_progress', fileHash: 'x', json: encodeTopic(JSON.parse(SAMPLES.find((x) => x.name === 'solar-system-1')!.text)) };
    const locked = buildEntries({ builtins: solar, files: [], stored: [stored1], activeTopicId: null });
    const [g] = groups(locked);
    expect(locked).toHaveLength(1);
    expect(g).toMatchObject({ kind: 'series', id: SOLAR_SERIES_ID, title: 'The Solar System', of: 3 });
    expect(partRow(g, 2)?.locked).toBeTruthy();
    const open = groups(buildEntries({ builtins: solar, files: [], stored: [stored1], activeTopicId: null, passed: new Set(['id-s1']) }))[0];
    expect(partRow(open, 2)?.locked).toBeNull();
    expect(partRow(open, 3)?.locked).toBeTruthy();
  });

  test('two parts with one series id form one group with the shared title', async () => {
    const e = entries({ files: [await partFile(1), await partFile(2), await toCandidate('x.json', { text: text(autoTopic('X')) })] });
    const [g] = groups(e);
    expect(e).toHaveLength(2);
    expect(g).toMatchObject({ kind: 'series', id: 's1', title: 'Solar system', of: 2 });
    expect(g.parts.map((q) => (q.kind === 'part' ? q.row.part : q.part))).toEqual([1, 2]);
  });

  test('part 2 is locked until part 1 has a passed exam', async () => {
    const files = [await partFile(1), await partFile(2)];
    const stored = [storedPart(1)];
    const [g] = groups(entries({ files, stored }));
    expect(partRow(g, 2)).toMatchObject({ locked: '🔒 Pass part 1 first', canStudy: false });
    expect(g.track.map((c) => c.state)).toEqual(['current', 'locked']);
    const [open] = groups(entries({ files, stored, passed: new Set(['id-part1.json']) }));
    expect(partRow(open, 2)).toMatchObject({ locked: null, canStudy: true });
  });

  test('a part with a saved topic is never locked', async () => {
    const [g] = groups(entries({ files: [await partFile(1), await partFile(2)], stored: [storedPart(1), storedPart(2)] }));
    expect(partRow(g, 2)?.locked).toBeNull();
  });

  test('a missing part shows and does not block', async () => {
    const [g] = groups(entries({ files: [await partFile(1, 3), await partFile(3, 3)] }));
    expect(g.parts[1]).toEqual({ kind: 'missing', part: 2 });
    expect(g.track[1].state).toBe('missing');
    expect(partRow(g, 3)?.locked).toBeNull();
  });

  test('a broken part 1 with no saved copy does not block part 2', async () => {
    const broken = { ...partTopic(1, 2), exercises: [] };
    const [g] = groups(entries({ files: [await toCandidate('part1.json', { text: text(broken) }), await partFile(2)] }));
    // A broken file can't be read for its series: part 1 is missing from the group.
    expect(partRow(g, 2)?.locked).toBeNull();
  });

  test('an open-only part 1 blocks only when a provider is connected', async () => {
    const files = [await partFile(1, 2, 's1', { open: true }), await partFile(2)];
    expect(partRow(groups(entries({ files, hasProvider: false }))[0], 2)?.locked).toBeNull();
    expect(partRow(groups(entries({ files, hasProvider: true }))[0], 2)?.locked).toBe('🔒 Pass part 1 first');
  });

  test('series without an id stays as single rows', async () => {
    const e = entries({ files: [await toCandidate('a.json', { text: text({ ...partTopic(1, 2), series: { part: 1, of: 2 } }) })] });
    expect(e.map((x) => x.kind)).toEqual(['topic']);
  });

  test('two files claiming part 1: either passed opens part 2', async () => {
    const files = [await partFile(1), await toCandidate('copy.json', { text: text(partTopic(1, 2)) }), await partFile(2)];
    const stored = [storedPart(1), { ...storedPart(1), id: 'id-copy', source: 'copy.json' }];
    const [g] = groups(entries({ files, stored, passed: new Set(['id-copy']) }));
    expect(g.parts.filter((q) => q.kind === 'part' && q.row.part === 1)).toHaveLength(2);
    expect(partRow(g, 2)?.locked).toBeNull();
  });

  test('parts disagreeing on of use the largest', async () => {
    const [g] = groups(entries({ files: [await partFile(1, 2), await partFile(2, 3)] }));
    expect(g.of).toBe(3);
    expect(g.parts[2]).toEqual({ kind: 'missing', part: 3 });
  });

  test('a removed part file still belongs to its group', async () => {
    const [g] = groups(entries({ files: [await partFile(1)], stored: [storedPart(2)] }));
    expect(partRow(g, 2)).toMatchObject({ kind: 'removed' });
  });

  test('the group is active when one of its parts is', async () => {
    const [g] = groups(entries({ files: [await partFile(1), await partFile(2)], stored: [storedPart(1)], activeTopicId: 'id-part1.json' }));
    expect(g.active).toBe(true);
  });

  test('studyRefusal names the part and the series', async () => {
    const e = entries({ files: [await partFile(1), await partFile(2)], stored: [storedPart(1)] });
    expect(studyRefusal(e, 'part2.json')).toBe('Pass part 1 of “Solar system” first.');
    expect(studyRefusal(e, 'part1.json')).toBeNull();
    expect(studyRefusal(e, 'nope.json')).toBeNull();
  });

  test('a series card can be shared only with every part valid', async () => {
    const [ok] = groups(entries({ files: [await partFile(1), await partFile(2)] }));
    expect(ok.canShare).toBe(true);
    const [gap] = groups(entries({ files: [await partFile(1, 3), await partFile(2, 3)] }));
    expect(gap.canShare).toBe(false);
    const broken = await toCandidate('part2.json', { text: '{' });
    const [bad] = groups(entries({ files: [await partFile(1), broken], stored: [storedPart(2)] }));
    expect(bad.canShare).toBe(false);
  });
});

describe('share files in the folder', () => {
  test('a share file in the folder is a topic', async () => {
    const { shareText } = await import('../src/lib/topics/share');
    const t = makeTopic({ id: 'sh', title: 'Shared one', openCount: 0 });
    const body = await shareText([t], 'topic');
    const c = await toCandidate('x.moyu', { text: body });
    expect(c.validation.topic).toEqual(t);
    expect(c.title).toBe('Shared one');
    expect(c.hash).toBe(await sha256Hex(body));
  });

  test('a damaged share file shows the error and uses the saved copy', async () => {
    const { DAMAGED, shareText } = await import('../src/lib/topics/share');
    const f = JSON.parse(await shareText([makeTopic({ id: 'sh', openCount: 0 })], 'topic'));
    const c = await toCandidate('x.moyu', { text: JSON.stringify({ ...f, hash: '0'.repeat(64) }) });
    const [row] = await build({ files: [c], stored: [stored('x.moyu')] });
    expect(row.errors).toEqual([DAMAGED]);
    expect(row.note).toBe('File has errors; the saved copy is used');
    expect(row.canStudy).toBe(true);
  });
});

describe('canShare', () => {
  test('file rows can be shared, built-ins and removed rows can\'t', async () => {
    const rows = await build({
      builtins: [await toCandidate('builtin:b', { text: text(autoTopic('B')) })],
      files: [await toCandidate('a.json', { text: text(autoTopic('A')) })],
      stored: [stored('gone.json')],
    });
    expect(rows.map((r) => [r.source, r.canShare])).toEqual([['builtin:b', false], ['a.json', true], ['gone.json', false]]);
  });

  test('a broken file can\'t be shared', async () => {
    const [r] = await build({ files: [await toCandidate('a.json', { text: '{' })], stored: [stored('a.json')] });
    expect(r.canShare).toBe(false);
  });
});
