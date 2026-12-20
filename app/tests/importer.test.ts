import { describe, expect, test } from 'vitest';
import { readPaste, type Draft } from '../src/lib/topics/importer';
import { makeTopic } from './helpers/topics';

const fence = (o: unknown) => `Answer plan...\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\`\n`;
/** A raw topic (as a model writes it) with `n` auto exercises starting at index `from`. */
function raw(n: number, opts: { from?: number; title?: string; continues?: boolean; lessons?: object[] } = {}) {
  const t = makeTopic({ autoCount: n + (opts.from ?? 0), openCount: 0, title: opts.title });
  const o: Record<string, unknown> = { ...t, exercises: t.exercises.slice(opts.from ?? 0) };
  delete (o.meta as Record<string, unknown>).id;
  if (opts.lessons) o.lessons = opts.lessons;
  if (opts.continues) o.continues = true;
  return o;
}

describe('readPaste', () => {
  test('one valid topic is ready', () => {
    const s = readPaste(fence(raw(10)), null);
    expect(s.kind).toBe('ready');
    if (s.kind === 'ready') expect(s.topic.exercises).toHaveLength(10);
  });

  test('a topic with errors gives problems with exercise ids and a fix prompt', () => {
    const r = raw(10);
    (r.exercises as { lesson: string }[])[1].lesson = 'nope';
    const s = readPaste(fence(r), null);
    expect(s.kind).toBe('problems');
    if (s.kind !== 'problems') return;
    expect(s.title).toBe('Test topic');
    expect(s.errors.some((e) => e.exerciseId === 'a1')).toBe(true);
    expect(s.fixPrompt).toContain('- a1: ');
  });

  test('continues makes a draft; the next reply completes it', () => {
    const first = readPaste(fence(raw(6, { continues: true })), null);
    expect(first).toMatchObject({ kind: 'more', exercises: 6, title: 'Test topic' });
    if (first.kind !== 'more') return;
    expect(first.draft.replies).toBe(1);
    const second = readPaste(fence(raw(4, { from: 6 })), first.draft);
    expect(second.kind).toBe('ready');
    if (second.kind !== 'ready') return;
    expect(second.topic.exercises.map((e) => e.id)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9']);
    expect('continues' in second.topic).toBe(false);
  });

  test('three replies', () => {
    const a = readPaste(fence(raw(4, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const b = readPaste(fence(raw(3, { from: 4, continues: true })), a.draft);
    expect(b).toMatchObject({ kind: 'more', exercises: 7 });
    if (b.kind !== 'more') return;
    expect(b.draft.replies).toBe(2);
    const c = readPaste(fence(raw(3, { from: 7 })), b.draft);
    expect(c.kind).toBe('ready');
  });

  test('lessons from reply 2 are added once', () => {
    const l1 = { id: 'l1', title: 'Lesson one', summary: 'S' };
    const l2 = { id: 'l2', title: 'Lesson two', summary: 'S2' };
    const a = readPaste(fence(raw(6, { continues: true, lessons: [l1] })), null) as { kind: 'more'; draft: Draft };
    const b = readPaste(fence(raw(4, { from: 6, lessons: [l1, l2] })), a.draft);
    expect(b.kind).toBe('ready');
    if (b.kind === 'ready') expect(b.topic.lessons.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  test('several complete topics', () => {
    expect(readPaste(fence(raw(10)) + fence(raw(10, { title: 'Other' })), null)).toEqual({ kind: 'several' });
  });

  test('a different complete topic during a draft', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const s = readPaste(fence(raw(10, { title: 'Something else' })), a.draft);
    expect(s).toEqual({ kind: 'ask-discard', draft: a.draft, title: 'Test topic' });
  });

  test('reply 2 with no meta, or the title in other case, still continues', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const r2 = raw(4, { from: 6 });
    delete r2.meta;
    expect(readPaste(fence(r2), a.draft).kind).toBe('ready');
    expect(readPaste(fence(raw(4, { from: 6, title: ' test TOPIC ' })), a.draft).kind).toBe('ready');
  });

  test('a new chat with the same title (exercise ids already in the draft) asks before discarding', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null) as { kind: 'more'; draft: Draft };
    expect(readPaste(fence(raw(6, { continues: true })), a.draft)).toEqual({ kind: 'ask-discard', draft: a.draft, title: 'Test topic' });
    expect(readPaste(fence(raw(10)), a.draft).kind).toBe('ask-discard');
  });

  test('a cut-off reply during a draft keeps the draft and asks for that reply again', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const s = readPaste('```json\n{"format":"moyus-desk/topic","exercises":[{"id":"a6"', a.draft);
    expect(s).toMatchObject({ kind: 'resend', draft: a.draft });
    if (s.kind !== 'resend') return;
    expect(s.prompt).toMatch(/^Your last reply was cut off/);
    expect(s.prompt).toContain('Send that last reply again');
  });

  test('nothing for plain text', () => {
    expect(readPaste('Sure! Here is your plan.', null)).toEqual({ kind: 'nothing' });
  });

  test('cut-off reply gives problems with the cut-off fix prompt', () => {
    const s = readPaste('Plan\n```json\n{"format":"moyus-desk/topic","exercises":[{"id":"e1"', null);
    expect(s.kind).toBe('problems');
    if (s.kind !== 'problems') return;
    expect(s.title).toBeNull();
    expect(s.errors[0].message).toMatch(/^The reply was cut off or isn't valid JSON \(/);
    expect(s.fixPrompt.startsWith('Your last reply was cut off')).toBe(true);
  });

  test('a draft is never changed in place', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const before = JSON.stringify(a.draft);
    readPaste(fence(raw(4, { from: 6 })), a.draft);
    expect(JSON.stringify(a.draft)).toBe(before);
  });

  test('a series part goes to the series path', () => {
    const s = readPaste(fence({ ...raw(10), series: { part: 1, of: 2 } }), null);
    expect(s.kind).toBe('series');
    if (s.kind === 'series') expect(s.step.kind).toBe('collecting');
  });

  test('a series part during a topic draft asks to discard', () => {
    const a = readPaste(fence(raw(6, { continues: true })), null);
    if (a.kind !== 'more') throw new Error('expected more');
    const s = readPaste(fence({ ...raw(10, { title: 'Solar 1' }), series: { part: 1, of: 2 } }), a.draft);
    expect(s.kind).toBe('ask-discard');
  });

  test('a paste during a series draft continues the series', () => {
    const a = readPaste(fence({ ...raw(10), series: { part: 1, of: 2 } }), null);
    if (a.kind !== 'series') throw new Error('expected series');
    const s = readPaste(fence({ ...raw(10), series: { part: 2, of: 2 } }), a.step.draft);
    expect(s.kind === 'series' && s.step.kind).toBe('complete');
  });
});

describe('import fixes', () => {
  test('the same topic twice in one reply takes the last one', () => {
    const s = readPaste(fence(raw(8)) + 'Oops, corrected:\n' + fence(raw(10)), null);
    expect(s.kind).toBe('ready');
    if (s.kind === 'ready') expect(s.topic.exercises).toHaveLength(10);
  });

  test('two replies of a long topic pasted together merge', () => {
    const s = readPaste(fence(raw(6, { continues: true })) + fence(raw(4, { from: 6 })), null);
    expect(s.kind).toBe('ready');
    if (s.kind === 'ready') expect(s.topic.exercises).toHaveLength(10);
  });

  test('chained replies continue a waiting draft', () => {
    const a = readPaste(fence(raw(4, { continues: true })), null) as { kind: 'more'; draft: Draft };
    const s = readPaste(fence(raw(3, { from: 4, continues: true })) + fence(raw(3, { from: 7 })), a.draft);
    expect(s.kind).toBe('ready');
    if (s.kind === 'ready') expect(s.topic.exercises).toHaveLength(10);
  });

  test('no-break space indentation still reads', () => {
    const text = JSON.stringify(raw(10), null, 2).replace(/^ +/gm, (m) => '\u00A0'.repeat(m.length));
    expect(readPaste('```json\n' + text + '\n```', null).kind).toBe('ready');
  });
});

test('review: the same untitled reply twice keeps the later one', () => {
  const a = readPaste(fence(raw(4, { continues: true })), null) as { kind: 'more'; draft: Draft };
  const r2 = () => { const o = raw(6, { from: 4 }); delete (o.meta as Record<string, unknown>).title; return o; };
  const s = readPaste(fence(r2()) + fence(r2()), a.draft);
  expect(s.kind).toBe('ready');
  if (s.kind === 'ready') expect(s.topic.exercises).toHaveLength(10);
});

test('review: different titles in one paste are several', () => {
  expect(readPaste(fence(raw(10)) + fence(raw(10, { title: 'B' })), null).kind).toBe('several');
});
