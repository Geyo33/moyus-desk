// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ImportView from '../src/lib/panel/ImportView.svelte';
import type { ImportApi, StoredCopy } from '../src/lib/panel/importApi';
import { TopicSchema } from '../src/lib/topics/schema';
import type { StoredDraft } from '../src/lib/topics/draftRepo';
import type { TopicFile } from '../src/lib/topics/library';
import { makeTopic } from './helpers/topics';
import { part } from './helpers/share';
import { readTopicText, shareText } from '../src/lib/topics/share';
import type { Topic } from '../src/lib/topics/schema';
import type { PendingCreate } from '../src/lib/settings';

const fence = (o: unknown) => `Answer plan...\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\`\n`;
function raw(n: number, opts: { from?: number; title?: string; continues?: boolean } = {}) {
  const t = makeTopic({ autoCount: n + (opts.from ?? 0), openCount: 0, title: opts.title });
  const o: Record<string, unknown> = { ...t, meta: { title: t.meta.title, uiLanguage: 'en', targetLanguage: null }, exercises: t.exercises.slice(opts.from ?? 0) };
  if (opts.continues) o.continues = true;
  return o;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function setup(o: { clipboard?: string[]; draft?: StoredDraft | null; files?: TopicFile[]; read?: TopicFile; stored?: StoredCopy[]; pending?: PendingCreate | null; saveFails?: boolean; onsaved?: (source: string, title: string) => void } = {}) {
  const clips = [...(o.clipboard ?? [])];
  let draft = o.draft ?? null;
  const api = {
    readClipboard: vi.fn(async () => clips.shift() ?? ''),
    pickFile: vi.fn(async () => 'C:/x/reply.json'),
    readPath: vi.fn(async () => o.read ?? { name: 'reply.json', text: fence(raw(10)) }),
    listFiles: vi.fn(async () => o.files ?? []),
    listStored: vi.fn(async () => o.stored ?? []),
    saveFile: vi.fn(async (_name: string, _text: string) => {
      if (o.saveFails) throw new Error('disk full');
    }),
    saveFiles: vi.fn(async (_files: { name: string; text: string }[]) => {
      if (o.saveFails) throw new Error('b.json already exists');
    }),
    replaceFiles: vi.fn(async (_writes: { name: string; text: string }[], _deletes: string[]) => {}),
    getDraft: vi.fn(async () => draft),
    saveDraft: vi.fn(async (d: StoredDraft) => void (draft = d)),
    deleteDraft: vi.fn(async () => void (draft = null)),
    copy: vi.fn(async (_text: string) => {}),
    study: vi.fn(async () => {}),
    openLibrary: vi.fn(async () => {}),
    onDrop: vi.fn(async () => () => {}),
    getPending: vi.fn(async () => o.pending ?? null),
    clearPending: vi.fn(async () => {}),
  } satisfies ImportApi;
  render(ImportView, { props: { api, onsaved: o.onsaved } });
  return { api, user: userEvent.setup() };
}

const pasteButton = () => screen.findByRole('button', { name: 'Paste from clipboard' });

describe('ImportView', () => {
  test('opened from Welcome: Continue after a save sends the file and title back', async () => {
    const onsaved = vi.fn();
    const { user } = setup({ clipboard: [fence(raw(10))], onsaved });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(onsaved).toHaveBeenCalledWith('Test topic.json', 'Test topic');
  });

  test('not opened from Welcome: no Continue button', async () => {
    const { user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });

  test('paste button → preview → save writes a pretty file and shows Saved', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Test topic')).toBeTruthy();
    expect(screen.getByText(/^10 exercises:/)).toBeTruthy();
    expect(screen.getByText('Auto 0')).toBeTruthy();
    expect(screen.getByText('explained in en')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile).toHaveBeenCalledTimes(1);
    const [name, text] = api.saveFile.mock.calls[0];
    expect(name).toBe('Test topic.json');
    expect(text).toContain('\n  "format": "moyus-desk/topic"');
    expect(JSON.parse(text).meta.id).toMatch(UUID);
  });

  test('a language topic names the language it teaches', async () => {
    const r = raw(10);
    r.meta = { title: 'Zh', uiLanguage: 'en', targetLanguage: 'zh', level: 'B1' };
    const { user } = setup({ clipboard: [fence(r)] });
    await user.click(await pasteButton());
    expect(await screen.findByText('B1 · explained in en · learning zh')).toBeTruthy();
  });

  test('more than 3 warnings: the first 3, then a toggle for the rest', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (f: string) => readFileSync(`tests/fixtures/${f}`, 'utf8');
    const { user } = setup({ clipboard: [read('long-topic-reply1.md'), read('long-topic-reply2.md')] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Paste from clipboard' }));
    await screen.findByText(/^20 exercises:/);
    expect(screen.getAllByText(/^⚠/)).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: '+6 more' }));
    expect(screen.getAllByText(/^⚠/)).toHaveLength(9);
    await user.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByText(/^⚠/)).toHaveLength(3);
  });

  test('a failed save keeps the preview and says why', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))] });
    api.saveFile.mockRejectedValueOnce('Test topic.json already exists');
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    expect(await screen.findByText(/Couldn't save: Test topic.json already exists/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save to library' })).toBeTruthy();
    expect(screen.getByText('Auto 0')).toBeTruthy();
  });

  test('save twice writes once', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    await user.dblClick(await screen.findByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile).toHaveBeenCalledTimes(1);
  });

  test('a taken name gets -2', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))], files: [{ name: 'test topic.json', text: '{}' }] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile.mock.calls[0][0]).toBe('Test topic -2.json');
  });

  test('problems screen copies the fix prompt', async () => {
    const r = raw(10);
    (r.exercises as { lesson: string }[])[1].lesson = 'nope';
    const { api, user } = setup({ clipboard: [fence(r)] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/1 problem/)).toBeTruthy();
    expect(screen.getByText(/^a1: /)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy fix request' }));
    expect(api.copy.mock.calls[0][0]).toMatch(/^The topic file you sent has problems/);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Paste new answer' }));
    expect(await pasteButton()).toBeTruthy();
  });

  test('continues → reply 1 received; draft saved; second paste completes', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(6, { continues: true })), fence(raw(4, { from: 6 }))] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/Answer 1 received/)).toBeTruthy();
    expect(screen.getByText(/6 exercises so far/)).toBeTruthy();
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Paste from clipboard' }));
    expect(await screen.findByText(/^10 exercises:/)).toBeTruthy();
    // The draft stays until the topic is saved.
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.deleteDraft).toHaveBeenCalled();
  });

  test('Back from the preview of a long topic returns to its draft', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(6, { continues: true })), fence(raw(4, { from: 6 }))] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Paste from clipboard' }));
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/Answer 1 received/)).toBeTruthy();
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  test('a failed save keeps the long-topic draft', async () => {
    const { api, user } = setup({ draft: { topic: raw(6, { continues: true }), replies: 1 }, clipboard: [fence(raw(4, { from: 6 }))], saveFails: true });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    expect(await screen.findByText(/Couldn't save/)).toBeTruthy();
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  test('a finished long topic with problems drops the draft (the fix prompt asks for the whole file)', async () => {
    const last = raw(4, { from: 6 });
    (last.exercises as { lesson: string }[])[0].lesson = 'nope';
    const { api, user } = setup({ draft: { topic: raw(6, { continues: true }), replies: 1 }, clipboard: [fence(last)] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/1 problem\. The AI chat can fix it\./)).toBeTruthy();
    expect(api.deleteDraft).toHaveBeenCalled();
  });

  test('a finished long topic already in the library drops the draft', async () => {
    const saved = { ...raw(10), meta: { title: 'Test topic', id: 'abc', uiLanguage: 'en', targetLanguage: null } };
    const { api, user } = setup({ draft: { topic: raw(6, { continues: true }), replies: 1 }, clipboard: [fence(raw(4, { from: 6 }))], files: [{ name: 't.json', text: JSON.stringify(saved) }] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Already in your library')).toBeTruthy();
    expect(api.deleteDraft).toHaveBeenCalled();
  });

  test('draft on mount resumes at the next reply; discard deletes it', async () => {
    const draft = { topic: raw(6, { continues: true }), replies: 1 };
    const { api, user } = setup({ draft });
    expect(await screen.findByText(/Answer 1 received/)).toBeTruthy();
    // Discard asks first; Cancel keeps the draft.
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByText('Discard the answers so far?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(api.deleteDraft).toHaveBeenCalled();
    expect(await screen.findByText(/Paste the AI chat's whole answer/)).toBeTruthy();
  });

  test('a cut-off reply 2 keeps reply 1 and offers a prompt asking for that reply again', async () => {
    const draft = { topic: raw(6, { continues: true }), replies: 1 };
    const { api, user } = setup({ draft, clipboard: ['```json\n{"format":"moyus-desk/topic","exercises":[{"id":"a6"'] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/Answer 2 couldn't be read/)).toBeTruthy();
    expect(screen.getByText(/Answer 1 received/)).toBeTruthy();
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy fix request' }));
    expect(api.copy.mock.calls[0][0]).toContain('Send that last reply again');
  });

  test('a different topic during a draft asks before discarding', async () => {
    const draft = { topic: raw(6, { continues: true }), replies: 1 };
    const { api, user } = setup({ draft, clipboard: [fence(raw(10, { title: 'Other topic' }))] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/You're in the middle of “Test topic”/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Discard it' }));
    expect(api.deleteDraft).toHaveBeenCalled();
    expect(await screen.findByText('Other topic')).toBeTruthy();
  });

  test('read error stays on step 1', async () => {
    const { user } = setup({ read: { name: 'big.json', error: 'File is larger than 2 MB' } });
    await user.click(await screen.findByRole('button', { name: 'Open file…' }));
    expect(await screen.findByText(/big.json: File is larger than 2 MB/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Paste from clipboard' })).toBeTruthy();
  });

  test('ctrl+v pastes', async () => {
    setup();
    await pasteButton();
    fireEvent.paste(window, { clipboardData: { getData: () => fence(raw(10)) } });
    expect(await screen.findByRole('button', { name: 'Save to library' })).toBeTruthy();
  });

  test('nothing found and several topics show a message on step 1', async () => {
    const { user } = setup({ clipboard: ['Sure! Here is the plan.', fence(raw(10)) + fence(raw(10, { title: 'B' }))] });
    await user.click(await pasteButton());
    expect(await screen.findByText('No topic found in what you pasted.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Paste from clipboard' }));
    expect(await screen.findByText('This answer holds several topics. Paste them one at a time, or copy just the last code block.')).toBeTruthy();
  });

  test('duplicate shows Already in your library', async () => {
    const saved = { ...raw(10), meta: { title: 'Test topic', id: 'abc', uiLanguage: 'en', targetLanguage: null } };
    const { api, user } = setup({ clipboard: [fence(raw(10))], files: [{ name: 'Test topic.json', text: JSON.stringify(saved) }] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Already in your library')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save to library' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open library' }));
    expect(api.openLibrary).toHaveBeenCalled();
  });

  test('a topic whose file was removed comes back under its old file name', async () => {
    const snapshot = TopicSchema.parse({ ...raw(10), meta: { title: 'Test topic', id: '5dfbf7af-8e41-4717-a647-a3ffcf04e56c' } });
    const { api, user } = setup({ clipboard: [fence(raw(10))], stored: [{ source: 'old-name-01.json', topic: snapshot }] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/Back in your library: its progress and results come back/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile.mock.calls[0][0]).toBe('old-name-01.json');
  });

  test('a stored topic whose file is still there, or with other content, is not reused', async () => {
    const other = TopicSchema.parse({ ...raw(9), meta: { title: 'Test topic' } });
    const { api, user } = setup({ clipboard: [fence(raw(10))], stored: [{ source: 'other.json', topic: other }] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile.mock.calls[0][0]).toBe('Test topic.json');
  });

  test('Study this sends study with the file name, then opens the library', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await user.click(await screen.findByRole('button', { name: 'Study this' }));
    await waitFor(() => expect(api.openLibrary).toHaveBeenCalled());
    expect(api.study).toHaveBeenCalledWith('Test topic.json');
  });
});

describe('ImportView with a pending create', () => {
  const pending: PendingCreate = { exercisesPerCycle: 25, passScore: 0.8, subject: 'Test', at: '2026-12-07T10:00:00.000Z' };

  test('the form values are shown and saved, then cleared', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))], pending });
    await user.click(await pasteButton());
    expect(await screen.findByText(/Pass score 80% · 25 exercises before the exam — from your form/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(JSON.parse(api.saveFile.mock.calls[0][1]).session).toEqual({ exercisesPerCycle: 25, passScore: 0.8 });
    expect(api.clearPending).toHaveBeenCalledOnce();
    expect(api.clearPending.mock.invocationCallOrder[0]).toBeGreaterThan(api.saveFile.mock.invocationCallOrder[0]);
  });

  test("Use the file's values keeps the file's session and the pending create", async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))], pending });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: "Use the file's values" }));
    expect(screen.getByText(/Pass score 70% · 10 exercises before the exam/)).toBeTruthy();
    expect(screen.queryByText(/from your form/)).toBeNull();
    await user.click(screen.getByRole('button', { name: "Use your form's values" }));
    expect(screen.getByText(/from your form/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: "Use the file's values" }));
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(JSON.parse(api.saveFile.mock.calls[0][1]).session).toEqual({ exercisesPerCycle: 10, passScore: 0.7 });
    expect(api.clearPending).not.toHaveBeenCalled();
  });

  test('a failed save keeps the pending create', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))], pending, saveFails: true });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    expect(await screen.findByText(/Couldn't save/)).toBeTruthy();
    expect(api.clearPending).not.toHaveBeenCalled();
  });

  test('no pending create: the line is unchanged, no link', async () => {
    const { user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Pass score 70% · 10 exercises before the exam')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Use the file's values" })).toBeNull();
  });
});

describe('ImportView: review follow-ups', () => {
  const pending: PendingCreate = { exercisesPerCycle: 25, passScore: 0.8, subject: 'Test', at: '2026-12-07T10:00:00.000Z' };

  test('a saved copy with the form values is still found as a duplicate', async () => {
    const saved = { ...raw(10), meta: { title: 'Test topic', id: 'abc', uiLanguage: 'en', targetLanguage: null }, session: { exercisesPerCycle: 25, passScore: 0.8 } };
    setup({ clipboard: [fence(raw(10))], files: [{ name: 'Test topic.json', text: JSON.stringify(saved) }] });
    await userEvent.setup().click(await pasteButton());
    expect(await screen.findByText('Already in your library')).toBeTruthy();
  });

  test('the exercise-count warning follows the values in use', async () => {
    const { user } = setup({ clipboard: [fence(raw(10))], pending });
    await user.click(await pasteButton());
    expect(await screen.findByText(/File has 10 exercises; your form asked for 25/)).toBeTruthy();
    expect(screen.queryByText(/exercisesPerCycle is 10/)).toBeNull();
    await user.click(screen.getByRole('button', { name: "Use the file's values" }));
    expect(screen.queryByText(/your form asked for/)).toBeNull();
  });

  test('no count warning when the form matches the file', async () => {
    const { user } = setup({ clipboard: [fence(raw(10))], pending: { ...pending, exercisesPerCycle: 10 } });
    await user.click(await pasteButton());
    await screen.findByText(/from your form/);
    expect(screen.queryByText(/File has 10 exercises/)).toBeNull();
  });
});

describe('ImportView series', () => {
  const { readFileSync } = require('node:fs') as typeof import('node:fs');
  const read = (f: string) => readFileSync(`tests/fixtures/${f}`, 'utf8');
  const part = (p: number, of: number, title = `Solar ${p}: part`): Record<string, unknown> => ({ ...raw(10, { title }), series: { part: p, of } });
  const broken = (p: number, of: number) => {
    const o = part(p, of);
    (o.exercises as { lesson: string }[])[0].lesson = 'l9';
    return o;
  };

  test('opened from Welcome: Continue after a series save sends part 1 and the series title', async () => {
    const onsaved = vi.fn();
    const { api, user } = setup({ clipboard: [read('series-solar-reply.md')], onsaved });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save series to library' }));
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    const [[files]] = api.saveFiles.mock.calls;
    expect(onsaved).toHaveBeenCalledWith(files[0].name, 'Solar system');
    expect(screen.queryByRole('button', { name: 'Open library' })).toBeNull();
  });

  test('both solar parts in one paste: preview, then Save writes both with one series id', async () => {
    const { api, user } = setup({ clipboard: [read('series-solar-reply.md')] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Solar system')).toBeTruthy();
    expect(screen.getByText(/series of 2/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save series to library' }));
    expect(await screen.findByText('✓ Series saved · 2 parts')).toBeTruthy();
    expect(api.saveFiles).toHaveBeenCalledTimes(1);
    const files = api.saveFiles.mock.calls[0][0];
    expect(files).toHaveLength(2);
    const ids = files.map((f) => JSON.parse(f.text).series.id);
    expect(ids[0]).toMatch(UUID);
    expect(ids[1]).toBe(ids[0]);
    expect(api.deleteDraft).toHaveBeenCalled();
  });

  test('one part at a time: card shows part 2 waiting and the draft is saved', async () => {
    const { api, user } = setup({ clipboard: [fence(part(1, 2)), fence(part(2, 2))] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/paste part 2 here/)).toBeTruthy();
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(api.saveDraft.mock.calls[0][0]).toMatchObject({ kind: 'series', of: 2 });
    await user.click(screen.getByRole('button', { name: 'Paste from clipboard' }));
    expect(await screen.findByRole('button', { name: 'Save series to library' })).toBeTruthy();
  });

  test('a series draft on mount opens the card; Fix… shows the part problems and copies its fix prompt', async () => {
    const draft = { kind: 'series' as const, of: 2, parts: { 1: part(1, 2), 2: broken(2, 2) }, partial: null };
    const { api, user } = setup({ draft });
    await user.click(await screen.findByRole('button', { name: 'Fix…' }));
    expect(await screen.findByText(/Part 2: Solar 2: part/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy fix request' }));
    expect(api.copy.mock.calls[0][0]).toContain('Problems:');
    await user.click(screen.getByRole('button', { name: 'Back to series' }));
    expect(await screen.findByText(/paste part 2 here/)).toBeTruthy();
  });

  test('the same part again asks; Replace part 1 replaces it', async () => {
    const draft = { kind: 'series' as const, of: 3, parts: { 1: part(1, 3) }, partial: null };
    const { api, user } = setup({ draft, clipboard: [fence(part(1, 3, 'Solar 1: new'))] });
    await user.click(await pasteButton());
    expect(await screen.findByText('You already have part 1. Replace it with this one?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Replace part 1' }));
    expect(await screen.findByText('Part 1 · Solar 1: new')).toBeTruthy();
    expect(api.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ parts: expect.objectContaining({ 1: expect.anything() }) }));
  });

  test('a single topic mid-series asks; Keep collecting stays on the card', async () => {
    const draft = { kind: 'series' as const, of: 2, parts: { 1: part(1, 2) }, partial: null };
    const { user } = setup({ draft, clipboard: [fence(raw(10, { title: 'Lone' }))] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/This is a single topic, not a part of “Solar 1: part”./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep collecting' }));
    expect(await screen.findByText(/paste part 2 here/)).toBeTruthy();
  });

  test('a failed save stays on the preview with the error and keeps the draft', async () => {
    const { api, user } = setup({ clipboard: [read('series-solar-reply.md')], saveFails: true });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save series to library' }));
    expect(await screen.findByText(/Couldn't save: .*already exists/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save series to library' })).toBeTruthy();
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  test('Study part 1 sends study with part 1 file name', async () => {
    const { api, user } = setup({ clipboard: [read('series-solar-reply.md')] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save series to library' }));
    await user.click(await screen.findByRole('button', { name: 'Study part 1' }));
    await waitFor(() => expect(api.openLibrary).toHaveBeenCalled());
    expect(api.study).toHaveBeenCalledWith(api.saveFiles.mock.calls[0][0][0].name);
  });

  test('Discard on the card deletes the draft and goes back to Paste', async () => {
    const draft = { kind: 'series' as const, of: 2, parts: { 1: part(1, 2) }, partial: null };
    const { api, user } = setup({ draft });
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.getByText('Discard the parts so far?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(api.deleteDraft).toHaveBeenCalled();
    expect(await screen.findByText(/Paste the AI chat's whole answer/)).toBeTruthy();
  });

  test('a new part pasted while Discard asks closes the question', async () => {
    const draft = { kind: 'series' as const, of: 3, parts: { 1: part(1, 3) }, partial: null };
    const { user } = setup({ draft, clipboard: [fence(part(2, 3))] });
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.getByText('Discard the parts so far?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Paste from clipboard' }));
    await waitFor(() => expect(screen.queryByText('Discard the parts so far?')).toBeNull());
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  test('every part already in the library shows Already in your library', async () => {
    const files = [1, 2].map((p) => ({ name: `p${p}.json`, text: JSON.stringify({ ...part(p, 2), meta: { title: `Solar ${p}: part`, id: `m${p}`, uiLanguage: 'en', targetLanguage: null }, series: { id: 's', part: p, of: 2 } }) }));
    const { user } = setup({ clipboard: [fence(part(1, 2)) + fence(part(2, 2))], files });
    await user.click(await pasteButton());
    expect(await screen.findByText('Already in your library')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save series to library' })).toBeNull();
  });
});

describe('ImportView series review fixes', () => {
  const part = (p: number, of: number): Record<string, unknown> => ({ ...raw(10, { title: `Solar ${p}: part` }), series: { part: p, of } });

  test('a complete series draft on mount opens the preview', async () => {
    const draft = { kind: 'series' as const, of: 2, parts: { 1: part(1, 2), 2: part(2, 2) }, partial: null };
    setup({ draft });
    expect(await screen.findByRole('button', { name: 'Save series to library' })).toBeTruthy();
  });

  test('Back from the preview offers Preview series again', async () => {
    const { user } = setup({ clipboard: [fence(part(1, 2)) + fence(part(2, 2))] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'Preview series' }));
    expect(await screen.findByRole('button', { name: 'Save series to library' })).toBeTruthy();
  });

  test('a retry after a failed save plans names from a fresh folder list', async () => {
    const { api, user } = setup({ clipboard: [fence(part(1, 2)) + fence(part(2, 2))] });
    await user.click(await pasteButton());
    api.listFiles.mockResolvedValue([{ name: 'Solar 1- part.json', text: '{}' }]);
    await user.click(await screen.findByRole('button', { name: 'Save series to library' }));
    expect(api.saveFiles.mock.calls[0][0][0].name).toBe('Solar 1- part -2.json');
  });

  test('a single topic retry after a failed save takes a fresh name', async () => {
    const { api, user } = setup({ clipboard: [fence(raw(10))] });
    await user.click(await pasteButton());
    api.saveFile.mockRejectedValueOnce('Test topic.json already exists');
    api.listFiles.mockResolvedValue([{ name: 'Test topic.json', text: '{}' }]);
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Couldn't save/);
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    expect(api.saveFile.mock.calls[1][0]).toBe('Test topic -2.json');
    expect(await screen.findByText(/Saved/)).toBeTruthy();
  });

  test('a part that fits no series leaves no draft and says why', async () => {
    const { api, user } = setup({ clipboard: [fence(part(4, 3))] });
    await user.click(await pasteButton());
    expect(await screen.findByText("Part 4 doesn't fit a series of 3 parts.")).toBeTruthy();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });
});

describe('shared files', () => {
  const shared = async (topics: Topic[], kind: 'topic' | 'series' = 'topic') => shareText(topics, kind);
  const topicIn = async (text: string) => (await readTopicText(text)).topic!;

  test('an opened .moyu topic shows Shared topic and saves as .moyu with its ids', async () => {
    const t = makeTopic({ id: 'shared-1', title: 'Solar', openCount: 0 });
    const { api, user } = setup({ read: { name: 'Solar.moyu', text: await shared([t]) } });
    await user.click(await screen.findByRole('button', { name: 'Open file…' }));
    expect(await screen.findByText('Shared topic')).toBeTruthy();
    expect(screen.getByText('Solar')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save to library' }));
    await screen.findByText(/Saved to your library/);
    expect(api.saveFile).not.toHaveBeenCalled();
    const [[files]] = api.saveFiles.mock.calls;
    expect(files.map((f) => f.name)).toEqual(['Solar.moyu']);
    expect((await topicIn(files[0].text)).meta.id).toBe('shared-1');
    expect(files[0].text).not.toContain('Because 0');
  });

  test('a pasted share text with BOM and CRLF is read', async () => {
    const t = makeTopic({ id: 'p', title: 'Pasted share', openCount: 0 });
    const text = '\uFEFF' + (await shared([t])).replace(/\n/g, '\r\n');
    const { user } = setup({ clipboard: [text] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Shared topic')).toBeTruthy();
    expect(screen.getByText('Pasted share')).toBeTruthy();
  });

  test('a damaged file says so and offers no fix prompt', async () => {
    const f = JSON.parse(await shared([makeTopic({ id: 'a' })]));
    const { user } = setup({ clipboard: [JSON.stringify({ ...f, hash: '0'.repeat(64) })] });
    await user.click(await pasteButton());
    expect(await screen.findByText('This file is damaged.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy fix request' })).toBeNull();
  });

  test('a share for an id already there with the same content: Already in your library', async () => {
    const t = makeTopic({ id: 'a', openCount: 0 });
    const { api, user } = setup({ clipboard: [await shared([t])], files: [{ name: 'Mine.json', text: JSON.stringify(t) }] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Already in your library')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save to library' })).toBeNull();
    expect(api.saveFiles).not.toHaveBeenCalled();
  });

  test('another version: Replace writes over the old file name', async () => {
    const t = makeTopic({ id: 'a', openCount: 0 });
    const old = { ...t, exercises: t.exercises.slice(1) };
    const { api, user } = setup({ clipboard: [await shared([t])], files: [{ name: 'Mine.json', text: JSON.stringify(old) }] });
    await user.click(await pasteButton());
    expect(await screen.findByText('You have another version of this topic')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await screen.findByText(/Saved to your library/);
    const [[writes, deletes]] = api.replaceFiles.mock.calls;
    expect(writes.map((w) => w.name)).toEqual(['Mine.json']);
    expect(deletes).toEqual([]);
    expect(await topicIn(writes[0].text)).toEqual(t);
  });

  test('another version: Keep both saves a copy with fresh ids', async () => {
    const t = makeTopic({ id: 'a', openCount: 0 });
    const old = { ...t, exercises: t.exercises.slice(1) };
    const { api, user } = setup({ clipboard: [await shared([t])], files: [{ name: 'Test topic.json', text: JSON.stringify(old) }] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Keep both' }));
    await screen.findByText(/Saved to your library/);
    const [[files]] = api.saveFiles.mock.calls;
    expect(files[0].name).toBe('Test topic.moyu');
    expect((await topicIn(files[0].text)).meta.id).toMatch(UUID);
    expect(api.replaceFiles).not.toHaveBeenCalled();
  });

  test('a shared series previews every part and saves one .moyu per part', async () => {
    const parts = [part(1, 2, 'S1', 'Sun'), part(2, 2, 'S1', 'Moons')];
    const { api, user } = setup({ clipboard: [await shared(parts, 'series')] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Shared topic')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save series to library' }));
    await screen.findByText(/Series saved · 2 parts/);
    const [[files]] = api.saveFiles.mock.calls;
    expect(files.map((f) => f.name)).toEqual(['Sun.moyu', 'Moons.moyu']);
    const saved = await Promise.all(files.map((f) => topicIn(f.text)));
    expect(saved.map((t) => [t.meta.id, t.series?.id])).toEqual([['t1', 'S1'], ['t2', 'S1']]);
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  test('Back from a shared series goes to Paste', async () => {
    const { user } = setup({ clipboard: [await shared([part(1, 2), part(2, 2)], 'series')] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'Paste from clipboard' })).toBeTruthy();
  });

  test('create form values are not applied to a shared import', async () => {
    const t = makeTopic({ id: 'a', openCount: 0 });
    const { user } = setup({ clipboard: [await shared([t])], pending: { exercisesPerCycle: 30, passScore: 0.9 } as PendingCreate });
    await user.click(await pasteButton());
    expect(await screen.findByText(/Pass score 70% · 10 exercises before the exam/)).toBeTruthy();
    expect(screen.queryByText(/from your form/)).toBeNull();
    expect(screen.queryByRole('button', { name: "Use the file's values" })).toBeNull();
  });

  test('a shared file pasted during a long-topic draft keeps the draft', async () => {
    const draft = { topic: raw(10, { continues: true }), replies: 1 } as StoredDraft;
    const { api, user } = setup({ draft, clipboard: [await shared([makeTopic({ id: 'a', openCount: 0 })])] });
    await user.click(await pasteButton());
    expect(await screen.findByText('Shared topic')).toBeTruthy();
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  test('Back from a shared preview returns to the series being collected', async () => {
    const draft = { kind: 'series' as const, of: 2, parts: { 1: part(1, 2) }, partial: null };
    const { api, user } = setup({ draft, clipboard: [await shared([makeTopic({ id: 'x', openCount: 0 })])] });
    await user.click(await pasteButton());
    await screen.findByText('Shared topic');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/paste part 2 here/)).toBeTruthy();
    // Every save keeps part 1 (mount re-saves the same draft).
    for (const [d] of api.saveDraft.mock.calls) expect(Object.keys((d as { parts: object }).parts)).toEqual(['1']);
  });

  test('Import another after a shared save returns to a long-topic draft', async () => {
    const draft = { topic: raw(10, { continues: true }), replies: 1 } as StoredDraft;
    const { user } = setup({ draft, clipboard: [await shared([makeTopic({ id: 'x', openCount: 0 })])] });
    await user.click(await pasteButton());
    await user.click(await screen.findByRole('button', { name: 'Save to library' }));
    await user.click(await screen.findByRole('button', { name: 'Import another' }));
    expect(await screen.findByText('Paste answer 2')).toBeTruthy();
  });

  test('one part of a series on its own is refused', async () => {
    const { api, user } = setup({ clipboard: [await shared([part(2, 3)])] });
    await user.click(await pasteButton());
    expect(await screen.findByText(/This is one part of a series/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save to library' })).toBeNull();
    expect(api.saveFiles).not.toHaveBeenCalled();
  });

  test('another version never says Back in your library', async () => {
    const t = makeTopic({ id: 'a', openCount: 0 });
    const old = { ...t, exercises: t.exercises.slice(1) };
    const { user } = setup({
      clipboard: [await shared([t])],
      files: [{ name: 'Mine.json', text: JSON.stringify(old) }],
      stored: [{ source: 'Gone.json', topic: t }],
    });
    await user.click(await pasteButton());
    expect(await screen.findByText('You have another version of this topic')).toBeTruthy();
    expect(screen.queryByText(/Back in your library/)).toBeNull();
  });
});
