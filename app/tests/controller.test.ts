import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import { mulberry32 } from '../src/lib/study/cycle';
import { StudyController, type Port } from '../src/lib/study/controller';
import type { PanelData, PanelView } from '../src/lib/panel/protocol';
import type { TopicFile } from '../src/lib/topics/library';
import { libraryRows } from './helpers/library';
import type { Answer } from '../src/lib/study/present';
import * as repo from '../src/lib/study/repo';
import type { CompanionStatus } from '../src/lib/study/status';
import type { TickInput } from '../src/lib/study/trigger';
import { DEFAULT_SETTINGS, type Settings } from '../src/lib/settings';
import { SAMPLES } from '../src/lib/topics/samples';
import { makeTopic } from './helpers/topics';
import { encodeTopic } from '../src/lib/topics/encode';
import { companionState } from '../src/lib/study/companionState';
import { trayTooltip, waitingText } from '../src/lib/study/status';
import { providerError } from '../src/lib/providers/errors';
import { ALL_KINDS, type ErrorKind, type LLMProvider } from '../src/lib/providers/types';
import { addDevPoints } from '../src/lib/rewards/ledger';
import { wornItems, type Worn } from '../src/lib/shop/shop';
import type { WardrobePayload } from '../src/lib/shop/wardrobe';

class FakePort implements Port {
  opened: PanelView[] = [];
  sent: PanelData[] = [];
  closed = 0;
  focused = 0;
  folderOpened = 0;
  files: TopicFile[] = [];
  /** Whether a panel window exists right now (as Rust would answer). */
  panelOpen = false;
  async openPanel(v: PanelView) { this.opened.push(v); this.panelOpen = true; }
  async closePanel() { this.closed++; this.panelOpen = false; }
  async focusPanel() { this.focused++; }
  async isPanelOpen() { return this.panelOpen; }
  async send(d: PanelData) { this.sent.push(d); }
  async listTopicFiles() { return this.files; }
  async openTopicsFolder() { this.folderOpened++; }
  chimes = 0;
  tray: string[] = [];
  async playChime() { this.chimes++; }
  async setTrayStatus(text: string) { this.tray.push(text); }
  shown = 0;
  async showCompanion() { this.shown++; }
  last() { return this.sent.at(-1)!; }
}

let db: Db;
let port: FakePort;
let c: StudyController;

const states = async () => (await db.select<{ state: string }>('select state from cycle_items')).map((r) => r.state);
const count = (s: string[], v: string) => s.filter((x) => x === v).length;

/** A valid answer for whatever the panel was sent. */
function answerFor(d: PanelData): Answer {
  if (d.view !== 'exercise') throw new Error(`not an exercise: ${d.view}`);
  const e = d.payload.exercise;
  switch (e.type) {
    case 'mcq': return { selected: [0] };
    case 'true_false': return { value: true };
    case 'numeric':
    case 'short_text': return { text: '1' };
    case 'cloze': return { blanks: e.parts.slice(1).map(() => 'x') };
    case 'ordering': return { order: e.items };
    case 'matching': return { pairs: e.left.map((l, i) => [l, e.right[i]] as [string, string]) };
    case 'open': return { text: 'my answer' };
  }
}

async function studyGeneral() {
  await c.onLibraryAction({ kind: 'study', source: 'builtin:general-knowledge' });
}
async function pull() {
  const r = await c.helpMeStudy();
  await c.onPanelReady('exercise');
  return r;
}

beforeEach(async () => {
  db = openTestDb();
  port = new FakePort();
  c = new StudyController(db, port, { rng: mulberry32(1), now: () => new Date(2026, 10, 22, 10) });
  await c.start();
});

describe('StudyController', () => {
  test('no active topic: never drowsy (nothing on screen would change)', async () => {
    const seen: CompanionStatus[] = [];
    let now = new Date(2026, 10, 22, 10);
    const cc = new StudyController(db, port, { rng: mulberry32(1), now: () => now, onStatus: (s) => seen.push(s) });
    await cc.start();
    for (let i = 0; i <= 70; i++) {
      now = new Date(now.getTime() + 1000);
      await cc.onTick({ idleMs: i * 1000, fullscreen: false, steppedBack: false, hidden: false });
    }
    expect(seen.some((s) => s.state.drowsy)).toBe(false);
  });

  test('reset of a removed file topic uses its snapshot', async () => {
    port.files = [{ name: 'x.json', text: JSON.stringify(makeTopic()) }];
    await c.openLibrary();
    await c.onPanelReady('library');
    await c.onLibraryAction({ kind: 'study', source: 'x.json' });
    await pull();
    await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    port.files = [];
    await c.onLibraryAction({ kind: 'rescan' });
    const id = (await repo.getActiveTopicId(db))!;
    expect((await repo.cycleCounts(db, id))!.answered).toBe(1);
    await c.onLibraryAction({ kind: 'reset', source: 'x.json' });
    expect(await repo.cycleCounts(db, id)).toMatchObject({ answered: 0 });
    const lib = port.last();
    expect(lib.view === 'library' && libraryRows(lib.entries).find((r) => r.source === 'x.json')).toMatchObject({ kind: 'removed', canReset: true });
  });

  async function removedTopic() {
    port.files = [{ name: 'x.json', text: JSON.stringify(makeTopic()) }];
    await c.openLibrary();
    await c.onPanelReady('library');
    await c.onLibraryAction({ kind: 'study', source: 'x.json' });
    await pull();
    port.files = [];
    await c.onLibraryAction({ kind: 'rescan' });
    return (await repo.getActiveTopicId(db))!;
  }

  test('Study this on an open-only topic without a provider says why', async () => {
    port.files = [{ name: 'o.json', text: JSON.stringify(makeTopic({ autoCount: 0, openCount: 3, title: 'Essays' })) }];
    await c.onLibraryAction({ kind: 'study', source: 'o.json' });
    expect(await repo.getActiveTopicId(db)).toBeNull();
    const lib = port.last();
    expect(lib.view === 'library' && lib.message).toBe('“Essays” has only open exercises: connect a provider to study it.');
    await c.onLibraryAction({ kind: 'rescan' });
    const again = port.last();
    expect(again.view === 'library' && again.message).toBeUndefined();
  });

  test('a refusal is sent once: reopening Topics shows no old message', async () => {
    port.files = [{ name: 'o.json', text: JSON.stringify(makeTopic({ autoCount: 0, openCount: 3, title: 'Essays' })) }];
    await c.onLibraryAction({ kind: 'study', source: 'o.json' });
    expect(port.last().view === 'library' && (port.last() as { message?: string }).message).toBeTruthy();
    await c.onPanelReady('library');
    const again = port.last();
    expect(again.view === 'library' && again.message).toBeUndefined();
  });

  test('a folder read error shows while it holds, and goes once the folder reads again', async () => {
    const files = port.listTopicFiles;
    port.listTopicFiles = async () => { throw new Error('denied'); };
    await c.onPanelReady('library');
    expect((port.last() as { message?: string }).message).toBe("Can't read the topics folder: Error: denied");
    await c.onPanelReady('library');
    expect((port.last() as { message?: string }).message).toBe("Can't read the topics folder: Error: denied");
    port.listTopicFiles = files;
    await c.onPanelReady('library');
    expect((port.last() as { message?: string }).message).toBeUndefined();
  });

  test('remove of a File removed topic deletes it and leaves no topic active', async () => {
    const id = await removedTopic();
    await c.onLibraryAction({ kind: 'remove', source: 'x.json' });
    expect((await repo.listTopics(db)).some((s) => s.id === id)).toBe(false);
    expect(await repo.getActiveTopicId(db)).toBeNull();
    const lib = port.last();
    expect(lib.view === 'library' && libraryRows(lib.entries).some((r) => r.source === 'x.json')).toBe(false);
    expect(await c.helpMeStudy()).toBe('no-topic');
  });

  test('remove is refused while the topic file is in the folder', async () => {
    const id = await removedTopic();
    port.files = [{ name: 'x.json', text: JSON.stringify(makeTopic()) }];
    await c.onLibraryAction({ kind: 'remove', source: 'x.json' });
    expect((await repo.listTopics(db)).some((s) => s.id === id)).toBe(true);
  });

  test('the library Import topic… action opens the import view', async () => {
    await c.onLibraryAction({ kind: 'import' });
    expect(port.opened).toEqual(['import']);
    await c.openImport();
    expect(port.opened).toEqual(['import', 'import']);
  });

  test('Create topic… (library action or menu) opens the create view', async () => {
    await c.onLibraryAction({ kind: 'create' });
    expect(port.opened).toEqual(['create']);
    await c.openCreate();
    expect(port.opened).toEqual(['create', 'create']);
  });

  test('study of a file saved after the last scan rescans first', async () => {
    await c.openLibrary();
    await c.onPanelReady('library');
    port.files = [{ name: 'new.json', text: JSON.stringify(makeTopic({ title: 'Fresh' })) }];
    await c.onLibraryAction({ kind: 'study', source: 'new.json' });
    const id = (await repo.getActiveTopicId(db))!;
    expect((await repo.getTopic(db, id))?.meta.title).toBe('Fresh');
  });

  test('no active topic opens the library', async () => {
    expect(await c.helpMeStudy()).toBe('no-topic');
    expect(port.opened).toEqual(['library']);
  });

  test('library lists built-ins first, then folder files with their errors', async () => {
    port.files = [{ name: 'bad.json', text: '{' }];
    await c.openLibrary();
    await c.onPanelReady('library');
    const d = port.last();
    if (d.view !== 'library') throw new Error('view');
    expect(libraryRows(d.entries).map((r) => r.source)).toEqual(['builtin:general-knowledge', 'builtin:spanish-basics', 'builtin:chinese-conversation', 'builtin:solar-system-1', 'builtin:solar-system-2', 'builtin:solar-system-3', 'bad.json']);
    expect(libraryRows(d.entries)[6].errors.length).toBe(1);
  });

  test('a locked built-in series part is refused like a locked file part', async () => {
    await c.openLibrary();
    await c.onPanelReady('library');
    await c.onLibraryAction({ kind: 'study', source: 'builtin:solar-system-2' });
    const d = port.last();
    expect(d.view === 'library' && d.message).toBe('Pass part 1 of “The Solar System” first.');
    expect(await repo.getActiveTopicId(db)).toBeNull();
  });

  describe('whenFree', () => {
    const ran = vi.fn(async () => {});
    beforeEach(() => void ran.mockClear());

    test('runs when nothing is open, also with a question bubble up', async () => {
      expect(await c.whenFree(ran)).toBe(true);
      await studyGeneral();
      expect(await c.askNow()).toBe(true);
      expect(await c.whenFree(ran)).toBe(true);
      expect(ran).toHaveBeenCalledTimes(2);
    });

    test('refuses while an exercise is open, and runs after it is closed', async () => {
      await studyGeneral();
      await pull();
      expect(await c.whenFree(ran)).toBe(false);
      expect(ran).not.toHaveBeenCalled();
      await c.onExerciseAction({ kind: 'close' });
      expect(await c.whenFree(ran)).toBe(true);
    });

    test.each<PanelView>(['import', 'create', 'provider'])('refuses while %s is open (unsaved work), also when the panel went there by itself', async (view) => {
      await c.openSettings();
      await c.onPanelReady('settings');
      expect(await c.whenFree(ran)).toBe(true);
      await c.onPanelReady(view);
      expect(await c.whenFree(ran)).toBe(false);
      port.panelOpen = false;
      await c.onPanelClosed();
      expect(await c.whenFree(ran)).toBe(true);
    });

    test('refuses while an exam runs', async () => {
      await studyGeneral();
      while ((await pull()) === 'opened') await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
      expect(await c.helpMeStudy()).toBe('exam');
      expect(await c.whenFree(ran)).toBe(false);
      expect(ran).not.toHaveBeenCalled();
    });

    test('a failure reaches the caller and later calls still work', async () => {
      await expect(c.whenFree(async () => { throw new Error('no'); })).rejects.toThrow('no');
      expect(await c.whenFree(ran)).toBe(true);
    });
  });

  test('onTopicStarted fires for library study and startTopic, not for a refusal', async () => {
    const started: string[] = [];
    const cc = new StudyController(db, port, { rng: mulberry32(1), now: () => new Date(2026, 10, 22, 10), onTopicStarted: (s) => started.push(s) });
    await cc.start();
    await cc.onLibraryAction({ kind: 'study', source: 'builtin:general-knowledge' });
    expect(await cc.startTopic('builtin:spanish-basics')).toBeNull();
    expect(await cc.startTopic('builtin:solar-system-2')).toBe('Pass part 1 of “The Solar System” first.');
    expect(started).toEqual(['builtin:general-knowledge', 'builtin:spanish-basics']);
    expect(port.opened).toEqual([]);
  });

  test('chinese sample without a provider: a cycle and an exam of its 18 auto exercises', async () => {
    await c.onLibraryAction({ kind: 'study', source: 'builtin:chinese-conversation' });
    const items = await db.select<{ exercise_id: string }>('select exercise_id from cycle_items');
    expect(items).toHaveLength(18);
    expect(items.map((i) => i.exercise_id)).not.toContain('ex-014');
    expect(items.map((i) => i.exercise_id)).not.toContain('ex-020');
    for (;;) {
      if ((await c.helpMeStudy()) !== 'opened') break;
      await c.onPanelReady('exercise');
      await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    }
    expect(await db.select('select * from exam_items')).toHaveLength(18);
  });

  test('dev builds also list the dev quick-check topic; release builds do not', async () => {
    const rows = async (dev: boolean) => {
      const p = new FakePort();
      const ctl = new StudyController(db, p, { rng: mulberry32(1), now: () => new Date(2026, 10, 22, 10), dev });
      await ctl.start();
      await ctl.openLibrary();
      await ctl.onPanelReady('library');
      const d = p.last();
      if (d.view !== 'library') throw new Error('view');
      return libraryRows(d.entries).map((r) => r.source);
    };
    expect(await rows(true)).toContain('builtin:dev-quick-check');
    expect(await rows(false)).not.toContain('builtin:dev-quick-check');
  });

  test('study then pull sends an exercise without its answer', async () => {
    await studyGeneral();
    const after = port.last();
    expect(after.view === 'library' && libraryRows(after.entries)[0].active).toBe(true);
    expect(await pull()).toBe('opened');
    expect(port.opened.at(-1)).toBe('exercise');
    const d = port.last();
    expect(d.view).toBe('exercise');
    if (d.view === 'exercise') expect(d.payload.mode).toBe('cycle');
    expect(JSON.stringify(d)).not.toContain('"answer"');
    expect(count(await states(), 'shown')).toBe(1);
  });

  test('pressing Help me study twice serves the same exercise', async () => {
    await studyGeneral();
    await pull();
    const first = JSON.stringify(port.last());
    await pull();
    expect(JSON.stringify(port.last())).toBe(first);
    expect(count(await states(), 'shown')).toBe(1);
  });

  test('opening Provider while an exercise is shown releases it', async () => {
    await studyGeneral();
    await pull();
    await c.openProvider();
    expect(port.opened.at(-1)).toBe('provider');
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('opening Settings while an exercise is shown releases it', async () => {
    await studyGeneral();
    await pull();
    await c.openSettings();
    expect(port.opened.at(-1)).toBe('settings');
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('opening the library while an exercise is shown releases it', async () => {
    await studyGeneral();
    await pull();
    await c.openLibrary();
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('submit then panel closed keeps the answer', async () => {
    await studyGeneral();
    await pull();
    await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    await c.onPanelClosed();
    const s = await states();
    expect(count(s, 'answered')).toBe(1);
    expect(count(s, 'shown')).toBe(0);
    expect(await db.select('select * from answers')).toHaveLength(1);
    expect(port.closed).toBe(1);
  });

  test('later and skip write and close', async () => {
    await studyGeneral();
    await pull();
    await c.onExerciseAction({ kind: 'later' });
    expect(count(await states(), 'queued')).toBe(1);
    await pull();
    await c.onExerciseAction({ kind: 'skip' });
    expect(count(await states(), 'queued')).toBe(0);
    expect(port.closed).toBe(2);
  });

  test('close puts the item back at the same position', async () => {
    await studyGeneral();
    await pull();
    const [before] = await db.select<{ exercise_id: string; position: number }>("select exercise_id, position from cycle_items where state = 'shown'");
    await c.onExerciseAction({ kind: 'close' });
    const [after] = await db.select<{ state: string; position: number }>('select state, position from cycle_items where exercise_id = $1', [before.exercise_id]);
    expect(after).toEqual({ state: 'pending', position: before.position });
    expect(port.closed).toBe(1);
  });

  test('a second press while the exercise is open focuses the panel instead of reloading it', async () => {
    await studyGeneral();
    await pull();
    const opened = port.opened.length;
    expect(await c.helpMeStudy()).toBe('opened');
    expect(port.opened.length).toBe(opened);
    expect(port.focused).toBe(1);
  });

  test('Help me study right after × (panel gone, close event not handled yet) opens a new panel', async () => {
    await studyGeneral();
    await pull();
    port.panelOpen = false; // × pressed; panel-closed still queued
    const opened = port.opened.length;
    expect(await c.helpMeStudy()).toBe('opened');
    expect(port.opened.length).toBe(opened + 1);
    expect(port.focused).toBe(0);
  });

  test('a panel that fails to open puts the item back and forgets the view', async () => {
    await studyGeneral();
    const real = port.openPanel.bind(port);
    port.openPanel = async () => {
      throw new Error('panel still closing');
    };
    await expect(c.helpMeStudy()).rejects.toThrow('panel still closing');
    expect(count(await states(), 'shown')).toBe(0);
    port.openPanel = real;
    await c.helpMeStudy();
    expect(port.focused).toBe(0);
    expect(port.opened.at(-1)).toBe('exercise');
  });

  test('a late panel-closed from the old window does not empty the new panel', async () => {
    await studyGeneral();
    port.panelOpen = false;
    await c.helpMeStudy(); // the new panel is open now
    await c.onPanelClosed(); // late event from the window that was closing
    await c.onPanelReady('exercise');
    expect(port.last().view).toBe('exercise');
    expect(count(await states(), 'shown')).toBe(1);
  });

  test('a failed save still closes the panel, reports it and puts the item back', async () => {
    const errors: string[] = [];
    const failing: Db = {
      select: (sql, p) => db.select(sql, p),
      execute: (sql, p) => (sql.includes('into answers') ? Promise.reject(new Error('disk full')) : db.execute(sql, p)),
    };
    const fc = new StudyController(failing, port, { rng: mulberry32(1), onError: (m) => errors.push(m) });
    await fc.onLibraryAction({ kind: 'study', source: 'builtin:general-knowledge' });
    await fc.helpMeStudy();
    await fc.onPanelReady('exercise');
    await fc.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    expect(port.closed).toBe(1);
    expect(errors).toEqual(["Couldn't save that. Try again."]);
    expect(count(await states(), 'shown')).toBe(0);
    expect(count(await states(), 'answered')).toBe(0);
  });

  test('the panel closed with × releases the item', async () => {
    await studyGeneral();
    await pull();
    port.panelOpen = false;
    await c.onPanelClosed();
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('restart releases shown items', async () => {
    await studyGeneral();
    await pull();
    const again = new StudyController(db, new FakePort(), { rng: mulberry32(2) });
    await again.start();
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('everything answered starts the exam; Help me study opens nothing', async () => {
    await studyGeneral();
    for (let i = 0; i < 10; i++) {
      await pull();
      await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    }
    const opened = port.opened.length;
    expect(await c.helpMeStudy()).toBe('exam');
    expect(port.opened.length).toBe(opened);
  });

  test('dev: try a type writes nothing', async () => {
    await c.tryType('matching');
    expect(port.opened.at(-1)).toBe('exercise');
    await c.onPanelReady('exercise');
    const d = port.last();
    if (d.view !== 'exercise') throw new Error('view');
    expect(d.payload.mode).toBe('dev');
    expect(d.payload.exercise.type).toBe('matching');
    await c.onExerciseAction({ kind: 'submit', answer: answerFor(d) });
    expect(await db.select('select * from answers')).toHaveLength(0);
    expect(port.closed).toBe(1);
  });

  test('open folder goes to the port', async () => {
    await c.onLibraryAction({ kind: 'open-folder' });
    expect(port.folderOpened).toBe(1);
  });

  test('panel ready for an exercise with nothing to show sends an empty view', async () => {
    await c.onPanelReady('exercise');
    expect(port.last().view).toBe('empty');
  });
});

describe('StudyController: push, bubble, queue, do-not-disturb', () => {
  let clock: Date;
  let statuses: CompanionStatus[];
  const TICK: TickInput = { idleMs: 0, fullscreen: false, steppedBack: false, hidden: false };
  const SETTINGS: Settings = { ...DEFAULT_SETTINGS, devIntervalSec: 5 };

  function make() {
    const ctl = new StudyController(db, port, {
      rng: mulberry32(1), now: () => clock, dev: true, onStatus: (s) => statuses.push(s),
    });
    ctl.setSettings(SETTINGS);
    return ctl;
  }
  async function tick(t: Partial<TickInput> = {}, sec = 1) {
    clock = new Date(clock.getTime() + sec * 1000);
    await c.onTick({ ...TICK, ...t });
  }
  /** Enough active time (5 s dev interval), then the pause that asks. */
  async function ask(t: Partial<TickInput> = {}) {
    for (let i = 0; i < 6; i++) await tick({ ...t, idleMs: 0 });
    await tick({ ...t, idleMs: 3_000 });
    await tick({ ...t, idleMs: 4_000 });
  }
  const status = () => statuses.at(-1)!;
  const shownRows = () =>
    db.select<{ exercise_id: string; position: number }>("select exercise_id, position from cycle_items where state = 'shown'");
  const stateOf = async (exerciseId: string) =>
    (await db.select<{ state: string }>('select state from cycle_items where exercise_id = $1', [exerciseId]))[0].state;
  async function lowestPending() {
    const [r] = await db.select<{ exercise_id: string }>("select exercise_id from cycle_items where state = 'pending' order by position limit 1");
    return r.exercise_id;
  }

  beforeEach(async () => {
    clock = new Date(2026, 10, 23, 10);
    statuses = [];
    c = make();
    await c.start();
    await studyGeneral();
    port.panelOpen = false;
    await c.onPanelClosed(); // the library panel closes
  });

  test('intro hold: no ask while on, asks once it is off', async () => {
    c.setIntro(true);
    await ask();
    expect(status().bubble).toBeNull();
    expect(port.chimes).toBe(0);
    c.setIntro(false);
    await ask();
    expect(status().bubble).not.toBeNull();
  });

  test('intro hold: no dozing while on', async () => {
    c.setIntro(true);
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 60_000 + i * 1000 });
    expect(status().state.dozing).toBe(false);
  });

  test('askNow shows the first question at once and counts a push', async () => {
    const first = await lowestPending();
    expect(await c.askNow()).toBe(true);
    expect(await shownRows()).toEqual([expect.objectContaining({ exercise_id: first })]);
    expect(status().bubble?.lessonTitle).toBeTruthy();
    expect(port.chimes).toBe(1);
    const [t] = await db.select<{ value: string }>("select value from settings where key = 'trigger'");
    expect(JSON.parse(t.value)).toMatchObject({ pushesToday: 1, studyMs: 0 });
  });

  test('askNow does nothing with a bubble up or no topic', async () => {
    await c.askNow();
    expect(await c.askNow()).toBe(false);
    expect(await shownRows()).toHaveLength(1);
    await c.onLibraryAction({ kind: 'unload' });
    expect(await c.askNow()).toBe(false);
  });

  test('dozes after 5 min of idle; stays asleep on input; opening the menu wakes it', async () => {
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 60_000 + i * 1000 });
    expect(status().state.dozing).toBe(true);
    await tick({ idleMs: 0 });
    expect(status().state.dozing).toBe(true);
    c.setMenuOpen(true);
    await vi.waitFor(() => expect(status().state.dozing).toBe(false));
  });

  test('tray actions wake it: do-not-disturb and Help me study', async () => {
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 60_000 + i * 1000 });
    expect(status().state.dozing).toBe(true);
    await c.setDnd('hour');
    expect(status().state.dozing).toBe(false);
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 400_000 + i * 1000 });
    expect(status().state.dozing).toBe(true);
    await c.helpMeStudy();
    expect(status().state.dozing).toBe(false);
  });

  test('drowsy after a minute without input; your next input ends it', async () => {
    for (let i = 0; i <= 60; i++) await tick({ idleMs: i * 1000 });
    expect(status().state.drowsy).toBe(true);
    await tick({ idleMs: 0 });
    expect(status().state.drowsy).toBe(false);
  });

  test('not drowsy while a question is up', async () => {
    await ask();
    expect(status().bubble).not.toBeNull();
    for (let i = 0; i <= 70; i++) await tick({ idleMs: 4_000 + i * 1000 });
    expect(status().state.drowsy).toBe(false);
  });

  test('a face click wakes it (wakeUp)', async () => {
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 60_000 + i * 1000 });
    expect(status().state.dozing).toBe(true);
    await c.wakeUp();
    expect(status().state.dozing).toBe(false);
  });

  test('an ask while dozing wakes it', async () => {
    for (let i = 0; i <= 300; i++) await tick({ idleMs: 60_000 + i * 1000 });
    expect(status().state.dozing).toBe(true);
    await ask();
    expect(status().bubble).not.toBeNull();
    expect(status().state.dozing).toBe(false);
  });

  test('an ask marks the lowest pending item shown, shows the bubble and chimes', async () => {
    const first = await lowestPending();
    await ask();
    expect(await shownRows()).toEqual([expect.objectContaining({ exercise_id: first })]);
    expect(status().bubble?.lessonTitle).toBeTruthy();
    expect(port.chimes).toBe(1);
  });

  test('no chime with the sound cue off', async () => {
    c.setSettings({ ...SETTINGS, soundCue: false });
    await ask();
    expect(status().bubble).not.toBeNull();
    expect(port.chimes).toBe(0);
  });

  test('asks while hidden; the timeout only runs while the bubble can be seen', async () => {
    await ask({ hidden: true });
    const [{ exercise_id }] = await shownRows();
    for (let i = 0; i < 200; i++) await tick({ hidden: true, idleMs: 10_000 });
    for (let i = 0; i < 200; i++) await tick({ steppedBack: true, fullscreen: true, idleMs: 10_000 });
    c.setMenuOpen(true);
    for (let i = 0; i < 200; i++) await tick({ idleMs: 10_000 });
    c.setMenuOpen(false);
    expect(await stateOf(exercise_id)).toBe('shown');
    for (let i = 0; i < 120; i++) await tick({ idleMs: 10_000 });
    expect(await stateOf(exercise_id)).toBe('queued');
    expect(status().bubble).toBeNull();
  });

  test('a tick 10 minutes late adds only 2 s to the timeout', async () => {
    await ask();
    const [{ exercise_id }] = await shownRows();
    for (let i = 0; i < 59; i++) await tick({ idleMs: 10_000 }, 600);
    expect(await stateOf(exercise_id)).toBe('shown'); // 59 × 2 s = 118 s
    await tick({ idleMs: 10_000 }, 600);
    expect(await stateOf(exercise_id)).toBe('queued');
  });

  test('Help now opens the item; × afterwards puts it back pending with no bubble', async () => {
    await ask();
    const [{ exercise_id }] = await shownRows();
    await c.bubbleAction('help');
    expect(port.opened.at(-1)).toBe('exercise');
    expect(status().bubble).toBeNull();
    await c.onPanelReady('exercise');
    expect(port.last().view).toBe('exercise');
    port.panelOpen = false;
    await c.onPanelClosed();
    expect(await stateOf(exercise_id)).toBe('pending');
    expect(await shownRows()).toEqual([]);
    expect(status().bubble).toBeNull();
  });

  test('Later queues the item; Skip sends it to the end', async () => {
    await ask();
    const [a] = await shownRows();
    await c.bubbleAction('later');
    expect(await stateOf(a.exercise_id)).toBe('queued');
    await ask();
    const [b] = await shownRows();
    await c.bubbleAction('skip');
    const [{ m }] = await db.select<{ m: number }>('select max(position) as m from cycle_items');
    const [row] = await db.select<{ state: string; position: number }>(
      'select state, position from cycle_items where exercise_id = $1', [b.exercise_id]);
    expect(row).toEqual({ state: 'pending', position: m });
  });

  test('Help me study with a bubble up opens the bubble item, nothing else shown', async () => {
    await ask();
    const [{ exercise_id }] = await shownRows();
    expect(await c.helpMeStudy()).toBe('opened');
    expect(await shownRows()).toEqual([expect.objectContaining({ exercise_id })]);
    expect(status().bubble).toBeNull();
    await c.onPanelReady('exercise');
    expect(port.last().view).toBe('exercise');
  });

  test('Queue (n) with a bubble up: bubble item pending, oldest queued shown', async () => {
    await ask();
    const [q] = await shownRows();
    await c.bubbleAction('later');
    await ask();
    const [b] = await shownRows();
    await c.openQueue();
    expect(await stateOf(b.exercise_id)).toBe('pending');
    expect(await stateOf(q.exercise_id)).toBe('shown');
    expect(status().bubble).toBeNull();
    expect(port.opened.at(-1)).toBe('exercise');
  });

  test('do-not-disturb queues the bubble item, holds asks, and turns off', async () => {
    await ask();
    const [{ exercise_id }] = await shownRows();
    await c.setDnd('hour');
    expect(await stateOf(exercise_id)).toBe('queued');
    expect(status().dndUntil).not.toBeNull();
    await ask();
    await ask();
    expect(await shownRows()).toEqual([]);
    await c.setDnd('off');
    await ask();
    expect(await shownRows()).toHaveLength(1);
  });

  test('picking another topic releases the bubble item; library or settings alone keep it', async () => {
    await ask();
    const [{ exercise_id }] = await shownRows();
    await c.openLibrary();
    await c.openSettings();
    expect(await stateOf(exercise_id)).toBe('shown');
    expect(status().bubble).not.toBeNull();
    await c.onLibraryAction({ kind: 'study', source: 'builtin:spanish-basics' });
    expect(await stateOf(exercise_id)).toBe('pending');
    expect(status().bubble).toBeNull();
  });

  test('unload: no active topic, idle, no asks; the round is kept', async () => {
    const id = (await repo.getActiveTopicId(db))!;
    await c.onLibraryAction({ kind: 'unload' });
    expect(await repo.getActiveTopicId(db)).toBeNull();
    expect(status().progress).toBeNull();
    expect(status().state.studying).toBe(false);
    await ask();
    await ask();
    expect(status().bubble).toBeNull();
    expect(await repo.openCycleId(db, id)).not.toBeNull();
    expect(await c.helpMeStudy()).toBe('no-topic');
  });

  test('reset with the bubble up for that topic drops the bubble without an error', async () => {
    const errors: string[] = [];
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, onError: (m) => errors.push(m), onStatus: (s) => statuses.push(s) });
    c.setSettings(SETTINGS);
    await c.start();
    await ask();
    expect(status().bubble).not.toBeNull();
    const before = status().progress!.total;
    await c.onLibraryAction({ kind: 'reset', source: 'builtin:general-knowledge' });
    expect(status().bubble).toBeNull();
    expect(errors).toEqual([]);
    expect(status().progress).toEqual({ answered: 0, total: before });
    expect(await shownRows()).toEqual([]);
  });

  test('no ask with 3 queued items', async () => {
    for (let i = 0; i < 3; i++) {
      await ask();
      await c.bubbleAction('later');
    }
    await ask();
    expect(await shownRows()).toEqual([]);
    expect(status().queued).toBe(3);
  });

  test('restart with a bubble up: item pending, no bubble, push still counted', async () => {
    await ask({ hidden: true });
    const [{ exercise_id }] = await shownRows();
    statuses = [];
    c = make();
    await c.start();
    expect(await stateOf(exercise_id)).toBe('pending');
    expect(status().bubble).toBeNull();
    expect((await repo.loadTrigger(db, clock)).pushesToday).toBe(1);
  });

  test('trigger state is saved within 30 s', async () => {
    for (let i = 0; i < 31; i++) await tick({ idleMs: 0 });
    expect((await repo.loadTrigger(db, clock)).studyMs).toBeGreaterThan(0);
  });

  test('an active topic with an empty open cycle still serves Help me study', async () => {
    await db.execute('delete from cycle_items');
    expect(await c.helpMeStudy()).toBe('opened');
  });

  test('the tray tooltip follows the bubble and the queue', async () => {
    await ask();
    expect(port.tray.at(-1)).toBe("Moyu's Desk · has a question");
    await c.bubbleAction('later');
    expect(port.tray.at(-1)).toBe("Moyu's Desk · 1 queued");
  });

  test('a tick that cannot ask touches no topic data', async () => {
    const sqls: string[] = [];
    const counting: Db = {
      select: (sql, p) => (sqls.push(sql), db.select(sql, p)),
      execute: (sql, p) => (sqls.push(sql), db.execute(sql, p)),
    };
    const cc = new StudyController(counting, port, { rng: mulberry32(1), now: () => clock, dev: true });
    cc.setSettings(SETTINGS);
    await cc.start();
    sqls.length = 0;
    for (let i = 0; i < 4; i++) {
      clock = new Date(clock.getTime() + 1000);
      await cc.onTick({ ...TICK, idleMs: 0 }); // building, not ready
    }
    expect(sqls).toEqual([]);
  });

  test('a failed Later on the bubble is reported and the item is not left shown', async () => {
    const errors: string[] = [];
    const failing: Db = {
      select: (sql, p) => db.select(sql, p),
      execute: (sql, p) => (sql.includes("set state = $1, queued_at = $2") && p?.[0] === 'queued' ? Promise.reject(new Error('disk full')) : db.execute(sql, p)),
    };
    c = new StudyController(failing, port, { rng: mulberry32(1), now: () => clock, dev: true, onError: (m) => errors.push(m), onStatus: (s) => statuses.push(s) });
    c.setSettings(SETTINGS);
    await c.start();
    await ask();
    const [{ exercise_id }] = await shownRows();
    await c.bubbleAction('later');
    expect(errors).toEqual(["Couldn't save that. Try again."]);
    expect(await stateOf(exercise_id)).toBe('pending');
    expect(status().bubble).toBeNull();
  });

  test('study time does not build while the queue is full', async () => {
    for (let i = 0; i < 3; i++) {
      await ask();
      await c.bubbleAction('later');
    }
    for (let i = 0; i < 40; i++) await tick({ idleMs: 0 });
    expect((await repo.loadTrigger(db, clock)).studyMs).toBe(0);
  });

  test('queue full, open the queue, then Settings: study time still does not build', async () => {
    for (let i = 0; i < 3; i++) {
      await ask();
      await c.bubbleAction('later');
    }
    await c.openQueue(); // one queued item is shown: 2 left in the queue
    await c.openSettings(); // it goes back: the queue is full again
    for (let i = 0; i < 40; i++) await tick({ idleMs: 0 });
    expect((await repo.loadTrigger(db, clock)).studyMs).toBe(0);
  });

  test('dev: every tick reports study time and the interval', async () => {
    const seen: { studyMs: number; intervalMs: number }[] = [];
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, onStudyTime: (d) => seen.push(d) });
    c.setSettings(SETTINGS);
    await c.start();
    for (let i = 0; i < 3; i++) await tick({ idleMs: 0 });
    expect(seen).toEqual([
      { studyMs: 0, intervalMs: 5_000 },
      { studyMs: 1_000, intervalMs: 5_000 },
      { studyMs: 2_000, intervalMs: 5_000 },
    ]);
  });

  test('after midnight the daily limit resets and asks resume', async () => {
    c.setSettings({ ...SETTINGS, pushesPerDay: 1 });
    await ask();
    await c.bubbleAction('later');
    await ask();
    expect(await shownRows()).toEqual([]);
    clock = new Date(2026, 10, 24, 0, 0, 1);
    await ask();
    expect(await shownRows()).toHaveLength(1);
    expect((await repo.loadTrigger(db, clock)).pushesToday).toBe(1);
  });

  test('study time is saved within 30 s even after activity stops', async () => {
    for (let i = 0; i < 4; i++) await tick({ idleMs: 0 });
    for (let i = 0; i < 30; i++) await tick({ idleMs: 120_000 });
    expect((await repo.loadTrigger(db, clock)).studyMs).toBeGreaterThan(0);
  });

  test('dev: Try a type with no match closes the panel and releases the exercise', async () => {
    const general = SAMPLES.filter((s) => s.name === 'general-knowledge'); // no cloze in it
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: general });
    await c.start();
    await pull();
    const closedBefore = port.closed;
    await c.tryType('cloze');
    expect(port.closed).toBe(closedBefore + 1);
    expect(await shownRows()).toEqual([]);
  });

  test('progress follows answers', async () => {
    expect(status().progress).toEqual({ answered: 0, total: 10 });
    await pull();
    await c.onExerciseAction({ kind: 'submit', answer: answerFor(port.last()) });
    expect(status().progress).toEqual({ answered: 1, total: 10 });
  });
});

describe('StudyController: exam', () => {
  // Small topics: a0–a2 true_false, difficulties 1, 2, 3; key of a_i = i even, variant inverted.
  const small = { name: 'small', text: JSON.stringify(makeTopic({ autoCount: 3, openCount: 0, title: 'Small' })) };
  const other = { name: 'other', text: JSON.stringify(makeTopic({ autoCount: 3, openCount: 0, title: 'Other' })) };
  let clock: Date;
  let statuses: CompanionStatus[];
  const TICK: TickInput = { idleMs: 0, fullscreen: false, steppedBack: false, hidden: false };
  // Short exam on: 1 s per exercise (3 s here).
  const SETTINGS: Settings = { ...DEFAULT_SETTINGS, devIntervalSec: 5, fastExam: true };

  function make() {
    const ctl = new StudyController(db, port, {
      rng: mulberry32(1), now: () => clock, dev: true, samples: [small, other], onStatus: (s) => statuses.push(s),
    });
    ctl.setSettings(SETTINGS);
    return ctl;
  }
  async function tick(t: Partial<TickInput> = {}, sec = 1) {
    clock = new Date(clock.getTime() + sec * 1000);
    await c.onTick({ ...TICK, ...t });
  }
  const status = () => statuses.at(-1)!;
  /** Answers every open item through the panel; ids in `wrong` get the wrong value. */
  async function answerAll(wrong: string[] = []) {
    for (;;) {
      if ((await c.helpMeStudy()) !== 'opened') return;
      await c.onPanelReady('exercise');
      const d = port.last();
      if (d.view !== 'exercise' || d.payload.exercise.type !== 'true_false') return;
      const prompt = d.payload.exercise.prompt;
      const i = Number(/Auto (\d+)/.exec(prompt)![1]);
      const key = (i % 2 === 0) !== prompt.includes('variant');
      await c.onExerciseAction({ kind: 'submit', answer: { value: wrong.includes(`a${i}`) ? !key : key } });
    }
  }
  const examRows = () => db.select<{ id: number; exam_ms: number; revealed_at: string | null }>('select id, exam_ms, revealed_at from exams');
  const topicStatus = async () => (await repo.listTopics(db)).find((t) => t.title === 'Small')!.status;

  beforeEach(async () => {
    clock = new Date(2026, 10, 23, 10);
    statuses = [];
    c = make();
    await c.start();
    await c.onLibraryAction({ kind: 'study', source: 'builtin:small' });
    port.panelOpen = false;
    await c.onPanelClosed();
    await tick(); // first tick after a start adds no time (no previous tick)
  });

  test('the last answer starts the exam with grades saved at once', async () => {
    await answerAll();
    expect(await examRows()).toHaveLength(1);
    expect(await db.select('select * from exam_items')).toHaveLength(3);
    expect(status().exam).toEqual({ pct: 0 });
    expect(status().progress).toBeNull();
    expect(status().state.examRunning).toBe(true);
  });

  test('the exam advances only while visible; being away does not pause it', async () => {
    await answerAll();
    await tick({ hidden: true });
    await tick({ steppedBack: true });
    c.setMenuOpen(true);
    await tick();
    c.setMenuOpen(false);
    expect(status().exam).toEqual({ pct: 0 });
    await tick({ idleMs: 600_000 });
    expect(status().exam).toEqual({ pct: 33 });
  });

  test('the exam keeps going with a panel view open', async () => {
    await answerAll();
    await c.openLibrary();
    await tick();
    expect(status().exam).toEqual({ pct: 33 });
  });

  test('a fail reveals a result, sets retake and builds the retake cycle', async () => {
    await answerAll(['a2']);
    for (let i = 0; i < 3; i++) await tick();
    expect(status().exam).toBeNull();
    expect(status().result).toMatchObject({ passed: false, score: 0.5 });
    expect(status().state.reveal).toMatchObject({ passed: false });
    expect(await topicStatus()).toBe('retake');
    expect(status().progress).toEqual({ answered: 0, total: 3 });
    expect((await examRows())[0].revealed_at).not.toBeNull();
  });

  test('no ask during the exam or while the result is unseen', async () => {
    await answerAll(['a2']);
    const ask = async () => {
      for (let i = 0; i < 6; i++) await tick({ idleMs: 0 });
      await tick({ idleMs: 3_000 });
      await tick({ idleMs: 4_000 });
    };
    await ask(); // the exam ends during these ticks
    expect(status().result).not.toBeNull();
    await ask();
    expect(status().bubble).toBeNull();
    expect(port.chimes).toBe(0);
  });

  test('a pass completes the topic; Help me study then opens the library', async () => {
    await answerAll();
    for (let i = 0; i < 3; i++) await tick();
    expect(status().result).toMatchObject({ passed: true, score: 1 });
    expect(await topicStatus()).toBe('completed');
    await c.openResults(); // seen; Help me study would open the unseen result first
    port.opened = [];
    expect(await c.helpMeStudy()).toBe('completed');
    expect(port.opened).toEqual(['library']);
  });

  test('Help me study during the exam says so', async () => {
    await answerAll();
    expect(await c.helpMeStudy()).toBe('exam');
  });

  test('quit mid-exam: the next launch resumes from the saved progress', async () => {
    await answerAll();
    for (let i = 0; i < 2; i++) await tick();
    for (let i = 0; i < 5; i++) await tick({ hidden: true }); // 5 s later: saved
    expect((await examRows())[0].exam_ms).toBe(2000);
    c = make();
    await c.start();
    expect(status().exam).toEqual({ pct: 66 });
    await tick(); // first tick after start: no time
    await tick();
    expect(status().exam).toBeNull();
    expect(status().result).not.toBeNull();
  });

  test('quit mid-exam loses at most one tick of progress', async () => {
    await answerAll();
    await tick();
    c = make();
    await c.start();
    expect(status().exam).toEqual({ pct: 33 });
  });

  test('the dev interval alone does not speed up the exam', async () => {
    c.setSettings({ ...SETTINGS, fastExam: false });
    await answerAll();
    for (let i = 0; i < 3; i++) await tick();
    expect(status().exam).toEqual({ pct: 16 }); // 3 s of 18 s
  });

  test('launch: a half-done reveal finishes, whatever the exam speed setting', async () => {
    await answerAll(['a2']);
    // Quit after reveal step (a): cycle finished, exam_ms short of the normal-speed duration.
    const [{ id }] = await examRows();
    await db.execute('update cycles set finished_at = $1 where id = (select cycle_id from exams where id = $2)', [clock.toISOString(), id]);
    await db.execute('update exams set exam_ms = 3000 where id = $1', [id]);
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: [small, other], onStatus: (s) => statuses.push(s) });
    c.setSettings({ ...SETTINGS, fastExam: false }); // 18 s now, 3 s saved
    await c.start();
    expect(status().exam).toBeNull();
    expect(status().result).toMatchObject({ passed: false });
    expect((await examRows())[0].revealed_at).not.toBeNull();
    expect(await repo.openCycleId(db, (await repo.getActiveTopicId(db))!)).not.toBeNull(); // the retake
  });

  test('result status carries points and unlocks from the DB', async () => {
    await answerAll();
    await runExam();
    expect(status().result).toMatchObject({ passed: true, points: 18, bonus: 30, unlocked: ['Grad cap', 'Star glasses'] });
    c = make();
    await c.start();
    expect(status().result).toMatchObject({ passed: true, points: 18, unlocked: ['Grad cap', 'Star glasses'] });
  });

  test('the results view shows the first-pass bonus', async () => {
    await answerAll();
    await runExam();
    await c.openResults();
    await c.onPanelReady('results');
    const d = port.last();
    expect(d.view === 'results' && d.payload).toMatchObject({ points: 18, bonus: 30 });
  });

  test('a fail result has no points and no unlocks', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(status().result).toMatchObject({ points: 0, bonus: null, unlocked: [] });
  });

  test('devAddPoints returns the balance', async () => {
    expect(await c.devAddPoints()).toBe(100);
    expect(await c.devAddPoints()).toBe(200);
  });

  test('launch: an unseen result brings the result bubble back', async () => {
    await answerAll(['a2']);
    await runExam();
    c = make();
    await c.start();
    expect(status().result).toMatchObject({ passed: false, score: 0.5 });
    expect(status().exam).toBeNull();
  });

  test('switching topic clears the passed/failed moment', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(status().state.reveal).not.toBeNull();
    await c.onLibraryAction({ kind: 'study', source: 'builtin:other' });
    expect(status().state.reveal).toBeNull();
  });

  test('launch: a fully answered cycle with no exam gets one', async () => {
    await answerAll();
    await db.execute('delete from exam_items');
    await db.execute('delete from exams');
    c = make();
    await c.start();
    expect(await examRows()).toHaveLength(1);
    expect(status().exam).toEqual({ pct: 0 });
  });

  test('launch: an exam saved without items is graded again', async () => {
    await answerAll();
    await db.execute('delete from exam_items');
    c = make();
    await c.start();
    expect(await db.select('select * from exam_items')).toHaveLength(3);
    expect(await examRows()).toHaveLength(1);
  });

  test('switching topic is blocked during the exam', async () => {
    await answerAll();
    const before = await repo.getActiveTopicId(db);
    await c.onLibraryAction({ kind: 'study', source: 'builtin:other' });
    expect(await repo.getActiveTopicId(db)).toBe(before);
    const lib = port.sent.filter((d) => d.view === 'library').at(-1)!;
    expect(lib.view === 'library' && libraryRows(lib.entries).every((r) => !r.canStudy && r.reason === 'Exam in progress')).toBe(true);
    expect(lib.view === 'library' && lib.message).toBe("Can't switch topics during an exam. Try again when it's over.");
  });

  test('tray tooltip: taking the exam, then results are in', async () => {
    await answerAll(['a2']);
    expect(port.tray.at(-1)).toContain('taking the exam');
    for (let i = 0; i < 3; i++) await tick();
    expect(port.tray.at(-1)).toContain('results are in');
  });

  const runExam = async (n = 3) => {
    for (let i = 0; i < n; i++) await tick();
  };
  const lastResults = () => {
    const d = port.sent.filter((x) => x.view === 'results').at(-1);
    return d?.view === 'results' ? d.payload : null;
  };
  const seenAt = async () => (await db.select<{ seen_at: string | null }>('select seen_at from exams order by id')).map((r) => r.seen_at);

  test('no spoilers: nothing about answers reaches the panel before the reveal', async () => {
    await answerAll(['a2']);
    await tick();
    const [{ id }] = await examRows();
    await c.openResults(id);
    await c.onPanelReady('results');
    expect(port.last()).toEqual({ view: 'empty', message: 'No results yet.' });
    const sent = JSON.stringify(port.sent);
    expect(sent).not.toContain('Because');
    expect(sent).not.toContain('Secret summary');
    expect(port.sent.some((d) => d.view === 'results')).toBe(false);
  });

  test('See results opens the results, marks them seen and resets study time', async () => {
    for (let i = 0; i < 3; i++) await tick();
    await c.setDnd('off'); // saves the trigger state
    expect((await repo.loadTrigger(db, clock)).studyMs).toBeGreaterThan(0);
    await answerAll(['a2']);
    await runExam();
    await c.openResults();
    expect(port.opened.at(-1)).toBe('results');
    await c.onPanelReady('results');
    expect(lastResults()).toMatchObject({ score: 0.5, passed: false, topicTitle: 'Small' });
    expect(lastResults()!.items).toHaveLength(3);
    expect((await seenAt())[0]).not.toBeNull();
    expect(status().result).toBeNull();
    expect((await repo.loadTrigger(db, clock)).studyMs).toBe(0);
  });

  test('Help me study with an unseen result opens it', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(await c.helpMeStudy()).toBe('opened');
    expect(port.opened.at(-1)).toBe('results');
  });

  test('show switches to an older exam; close closes the panel', async () => {
    await answerAll(['a2']);
    await runExam();
    const [{ id: first }] = await examRows();
    await c.openResults();
    await c.onPanelReady('results');
    await answerAll();
    await runExam(5);
    await c.openResults();
    await c.onPanelReady('results');
    expect(lastResults()!.history.map((h) => h.examId)).toHaveLength(2);
    expect(lastResults()!.examId).not.toBe(first);
    await c.onResultsAction({ kind: 'show', examId: first });
    expect(lastResults()!.examId).toBe(first);
    const closed = port.closed;
    await c.onResultsAction({ kind: 'close' });
    expect(port.closed).toBe(closed + 1);
  });

  test('reset of the active topic: fresh 0/3 round, results kept', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(await topicStatus()).toBe('retake');
    await c.onLibraryAction({ kind: 'reset', source: 'builtin:small' });
    expect(status().progress).toEqual({ answered: 0, total: 3 });
    expect(await topicStatus()).toBe('in_progress');
    const id = (await repo.getActiveTopicId(db))!;
    expect(await repo.revealedExams(db, id)).toHaveLength(1);
    const [k] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [await repo.openCycleId(db, id)]);
    expect(k.kind).toBe('first');
    expect(status().state.reveal).toBeNull();
  });

  test('reset and unload are refused during the exam', async () => {
    await answerAll();
    const running = await repo.runningExam(db);
    expect(running).not.toBeNull();
    const id = await repo.getActiveTopicId(db);
    await c.onLibraryAction({ kind: 'reset', source: 'builtin:small' });
    await c.onLibraryAction({ kind: 'unload' });
    expect((await repo.runningExam(db))?.id).toBe(running!.id);
    expect(await repo.getActiveTopicId(db)).toBe(id);
    expect(await db.select('select * from exam_items')).toHaveLength(3);
    expect(await repo.openCycleId(db, id!)).toBe(running!.cycleId);
  });

  test('unload hides an unseen result; the row keeps Results (new)', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(status().result).not.toBeNull();
    await c.onLibraryAction({ kind: 'unload' });
    expect(status().result).toBeNull();
    expect(status().state.reveal).toBeNull();
    const lib = port.sent.filter((d) => d.view === 'library').at(-1)!;
    expect(lib.view === 'library' && libraryRows(lib.entries).find((r) => r.title === 'Small')!.results).toBe('new');
  });

  test('switching away hides an unseen result; it comes back with its topic', async () => {
    await answerAll(['a2']);
    await runExam();
    expect(status().result).not.toBeNull();
    await c.onLibraryAction({ kind: 'study', source: 'builtin:other' });
    expect(status().result).toBeNull();
    const lib = port.sent.filter((d) => d.view === 'library').at(-1)!;
    expect(lib.view === 'library' && libraryRows(lib.entries).find((r) => r.title === 'Small')!.results).toBe('new');
    // The other topic's study time builds: the unseen result doesn't hold it.
    await c.setDnd('off');
    const before = (await repo.loadTrigger(db, clock)).studyMs;
    for (let i = 0; i < 3; i++) await tick();
    await c.setDnd('off');
    expect((await repo.loadTrigger(db, clock)).studyMs).toBeGreaterThan(before);
    await c.onLibraryAction({ kind: 'study', source: 'builtin:small' });
    expect(status().result).not.toBeNull();
  });

  test('library Results opens the latest exam and marks it seen', async () => {
    await answerAll(['a2']);
    await runExam();
    await c.onLibraryAction({ kind: 'results', source: 'builtin:small' });
    expect(port.opened.at(-1)).toBe('results');
    await c.onPanelReady('results');
    expect(lastResults()!.score).toBe(0.5);
    expect((await seenAt())[0]).not.toBeNull();
  });

  test('Replay after a pass draws a replay cycle', async () => {
    await answerAll();
    await runExam();
    await c.openResults();
    await c.onLibraryAction({ kind: 'study', source: 'builtin:small' });
    const kinds = (await db.select<{ kind: string }>('select kind from cycles order by id')).map((r) => r.kind);
    expect(kinds).toEqual(['first', 'replay']);
    port.panelOpen = false;
    await c.onPanelClosed();
    expect(await c.helpMeStudy()).toBe('opened');
  });

  /** Answers all but the last item, then the snapshot loses an answered exercise (grading throws), then the last. */
  async function answerAllBroken() {
    for (let k = 0; k < 2; k++) {
      await c.helpMeStudy();
      await c.onPanelReady('exercise');
      await c.onExerciseAction({ kind: 'submit', answer: { value: true } });
    }
    const [{ exercise_id: gone }] = await db.select<{ exercise_id: string }>("select exercise_id from cycle_items where state = 'answered' limit 1");
    const id = (await repo.getActiveTopicId(db))!;
    const t = makeTopic({ autoCount: 3, openCount: 0, title: 'Small' });
    await db.execute('update topics set json = $1 where id = $2', [encodeTopic({ ...t, meta: { ...t.meta, id }, exercises: t.exercises.filter((e) => e.id !== gone) }), id]);
    await c.helpMeStudy();
    await c.onPanelReady('exercise');
    await c.onExerciseAction({ kind: 'submit', answer: { value: true } });
  }
  async function fixSnapshot() {
    const id = (await repo.getActiveTopicId(db))!;
    const t = makeTopic({ autoCount: 3, openCount: 0, title: 'Small' });
    await db.execute('update topics set json = $1 where id = $2', [encodeTopic({ ...t, meta: { ...t.meta, id } }), id]);
  }

  test('a failed exam start is reported, not thrown; Help me study retries it', async () => {
    const errors: string[] = [];
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: [small, other], onError: (m) => errors.push(m), onStatus: (s) => statuses.push(s) });
    c.setSettings(SETTINGS);
    await c.start();
    await expect(answerAllBroken()).resolves.toBeUndefined();
    expect(errors.at(-1)).toBe("Couldn't start the exam. Try Help me study again.");
    expect(await examRows()).toHaveLength(0);
    // Data fixed: Help me study starts it.
    await fixSnapshot();
    expect(await c.helpMeStudy()).toBe('exam');
    expect(await examRows()).toHaveLength(1);
  });

  test('launch with an exam that cannot start still loads the trigger', async () => {
    await answerAllBroken();
    const errors: string[] = [];
    c = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: [small, other], onError: (m) => errors.push(m), onStatus: (s) => statuses.push(s) });
    c.setSettings(SETTINGS);
    await expect(c.start()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    await c.setDnd('hour'); // only works once the trigger is loaded
    expect((await repo.loadTrigger(db, clock)).dndUntil).not.toBeNull();
  });

  test('each answer sets noted', async () => {
    await c.helpMeStudy();
    await c.onPanelReady('exercise');
    await c.onExerciseAction({ kind: 'submit', answer: { value: true } });
    expect(status().state.notedAt).toBe(clock.getTime());
    expect(status().state.studying).toBe(true);
  });
});

describe('StudyController: model grading', () => {
  // a0, a1 true_false (difficulty 1, 2; key = i even) and o0 open (difficulty 2, one rubric point, passMark 0.6).
  const mixed = { name: 'mixed', text: JSON.stringify(makeTopic({ autoCount: 2, openCount: 1, title: 'Mixed' })) };
  const plain = { name: 'plain', text: JSON.stringify(makeTopic({ autoCount: 3, openCount: 0, title: 'Plain' })) };
  const PROVIDER = { kind: 'api', presetId: 'gemini', model: 'm' } as const;
  const WITH: Settings = { ...DEFAULT_SETTINGS, devIntervalSec: 5, fastExam: true, provider: PROVIDER };
  const WITHOUT: Settings = { ...WITH, provider: null };
  const VALID = (credit = 1) => JSON.stringify({ results: [{ id: 'o0', notes: '', points: [credit], feedback: 'Nice.' }] });
  const TICK: TickInput = { idleMs: 0, fullscreen: false, steppedBack: false, hidden: false };

  /** Replies in order: a string, a thrown kind, or a gate released by hand. */
  class FakeProvider implements LLMProvider {
    id = 'fake';
    calls = 0;
    replies: (string | ErrorKind | { gate: Promise<string> })[] = [];
    async complete(): Promise<string> {
      this.calls++;
      const r = this.replies.shift();
      if (r === undefined) throw providerError('network');
      if (typeof r === 'object') return r.gate;
      if ((ALL_KINDS as readonly string[]).includes(r)) throw providerError(r as ErrorKind);
      return r;
    }
  }
  let fake: FakeProvider;
  let clock: Date;
  let statuses: CompanionStatus[];
  const status = () => statuses.at(-1)!;

  function make(settings: Settings) {
    const ctl = new StudyController(db, port, {
      rng: mulberry32(1), now: () => clock, dev: true, samples: [mixed, plain], onStatus: (s) => statuses.push(s), provider: () => fake,
    });
    ctl.setSettings(settings);
    return ctl;
  }
  async function tick(sec = 1) {
    clock = new Date(clock.getTime() + sec * 1000);
    await c.onTick(TICK);
  }
  /** Answers every item the panel serves (all right; the open one gets text). */
  async function answerAll(max = 99) {
    for (let n = 0; n < max; n++) {
      if ((await c.helpMeStudy()) !== 'opened') return;
      await c.onPanelReady('exercise');
      const d = port.last();
      if (d.view !== 'exercise') return;
      const e = d.payload.exercise;
      if (e.type === 'open') await c.onExerciseAction({ kind: 'submit', answer: { text: 'my answer' } });
      else if (e.type === 'true_false') {
        const i = Number(/Auto (\d+)/.exec(e.prompt)![1]);
        await c.onExerciseAction({ kind: 'submit', answer: { value: (i % 2 === 0) !== e.prompt.includes('variant') } });
      } else return;
    }
  }
  async function study(source: string) {
    await c.onLibraryAction({ kind: 'study', source });
    port.panelOpen = false;
    await c.onPanelClosed();
  }
  const cycleIds = async () => {
    const id = (await repo.getActiveTopicId(db))!;
    const cyc = (await repo.openCycleId(db, id))!;
    return (await db.select<{ exercise_id: string }>('select exercise_id from cycle_items where cycle_id = $1', [cyc])).map((r) => r.exercise_id).sort();
  };
  const gate = () => {
    let release!: (s: string) => void;
    const p = new Promise<string>((r) => (release = r));
    fake.replies.push({ gate: p });
    return release;
  };

  beforeEach(async () => {
    clock = new Date(2026, 11, 4, 10);
    statuses = [];
    fake = new FakeProvider();
    c = make(WITH);
    await c.start();
    await tick();
  });

  test('open items join cycles only with a provider; the panel banner says how many are left out', async () => {
    c.setSettings(WITHOUT);
    await study('builtin:mixed');
    expect(await cycleIds()).toEqual(['a0', 'a1']);
    await c.helpMeStudy();
    await c.onPanelReady('exercise');
    const d = port.last();
    expect(d.view === 'exercise' && d.payload.openLeftOut).toBe(1);
    await c.onExerciseAction({ kind: 'close' });
    c.setSettings(WITH);
    await c.gradingIdle();
    expect(await cycleIds()).toEqual(['a0', 'a1']); // connecting later: a cycle already drawn keeps its items
    await c.onLibraryAction({ kind: 'reset', source: 'builtin:mixed' });
    expect(await cycleIds()).toEqual(['a0', 'a1', 'o0']); // a new round has them
  });

  describe('dev-only topics in a release build', () => {
    // Dev and release share the database: a dev build leaves the quick-check row behind.
    const devq = { name: 'dev-quick-check', text: mixed.text };
    function build(dev: boolean) {
      const ctl = new StudyController(db, port, {
        rng: mulberry32(1), now: () => clock, dev, samples: dev ? [devq, plain] : [plain], onStatus: (s) => statuses.push(s), provider: () => fake,
      });
      ctl.setSettings(WITH);
      return ctl;
    }
    async function leaveDevTopic(waiting = false) {
      c = build(true);
      await c.start();
      await study('builtin:dev-quick-check');
      if (waiting) {
        gate();
        await answerAll();
        for (let i = 0; i < 4; i++) await tick();
        expect(status().waiting).not.toBeNull();
      } else {
        await c.helpMeStudy();
        await c.onPanelReady('exercise');
        await c.onExerciseAction({ kind: 'submit', answer: { value: true } });
      }
    }
    async function release() {
      statuses = [];
      port = new FakePort();
      c = build(false);
      await c.start();
      await tick();
    }
    async function rows() {
      await c.openLibrary();
      await c.onPanelReady('library');
      const lib = port.last();
      if (lib.view !== 'library') throw new Error('no library');
      return libraryRows(lib.entries);
    }

    test('library hides the stored dev topic', async () => {
      await leaveDevTopic();
      await release();
      const r = await rows();
      expect(r.find((x) => x.source === 'builtin:dev-quick-check')).toBeUndefined();
      expect(r.some((x) => x.kind === 'removed')).toBe(false);
    });

    test('a dev topic left active counts as none', async () => {
      await leaveDevTopic();
      await release();
      expect(await c.helpMeStudy()).toBe('no-topic');
      expect(port.opened).not.toContain('exercise');
      expect(status().progress).toBeNull();
    });

    test('a waiting exam of the dev topic shows no waiting status', async () => {
      await leaveDevTopic(true);
      await release();
      expect(status().waiting).toBeNull();
      expect(status().state.waiting).toBe(false);
      expect(trayTooltip(status(), clock)).not.toContain('waiting');
    });

    test('a dev exam left running does not resume or reveal', async () => {
      c = build(true);
      await c.start();
      await study('builtin:dev-quick-check');
      fake.replies.push(VALID(1));
      await answerAll();
      expect(status().exam).not.toBeNull();
      await release();
      expect(status().exam).toBeNull();
      for (let i = 0; i < 10; i++) await tick();
      expect(status().exam).toBeNull();
      expect(status().state.reveal).toBeNull();
      expect(status().result).toBeNull();
    });

    test('a waiting dev exam is never sent for grading', async () => {
      await leaveDevTopic(true);
      const before = fake.calls;
      fake.replies = [VALID(1)];
      await release();
      for (let i = 0; i < 5; i++) await tick(60);
      await c.gradingIdle();
      expect(fake.calls).toBe(before);
      expect((await repo.waitingExams(db)).length).toBe(1);
    });

    test('a dev build still lists it', async () => {
      await leaveDevTopic();
      statuses = [];
      port = new FakePort();
      c = build(true);
      await c.start();
      expect((await rows()).find((x) => x.source === 'builtin:dev-quick-check')).toMatchObject({ kind: 'builtin' });
    });
  });

  test('with a provider: open items in the cycle, no banner', async () => {
    await study('builtin:mixed');
    expect(await cycleIds()).toEqual(['a0', 'a1', 'o0']);
    await c.helpMeStudy();
    await c.onPanelReady('exercise');
    const d = port.last();
    expect(d.view === 'exercise' && d.payload.openLeftOut).toBe(0);
  });

  test('graded during the phase: the reveal comes at its end with the open credit', async () => {
    await study('builtin:mixed');
    fake.replies.push(VALID(0));
    await answerAll();
    await c.gradingIdle();
    expect(fake.calls).toBe(1);
    expect(status().exam).not.toBeNull();
    for (let i = 0; i < 3; i++) await tick();
    // a0 1 × 1, a1 1 × 2, o0 0 × 2 → 3 / 5.
    expect(status().result).toMatchObject({ passed: false });
    expect(status().result!.score).toBeCloseTo(0.6);
    expect(status().state.reveal).toMatchObject({ passed: false });
  });

  test('phase over before grading: waiting, then the reveal when it lands', async () => {
    await study('builtin:mixed');
    const release = gate();
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    expect(status().exam).toBeNull();
    expect(status().waiting).toMatchObject({ inFlight: true });
    expect(status().state.waiting).toBe(true);
    expect(companionState(status().state, clock.getTime())).toBe('waiting');
    expect(status().result).toBeNull();
    release(VALID(1));
    await c.gradingIdle();
    expect(status().waiting).toBeNull();
    expect(status().result).toMatchObject({ passed: true, score: 1 });
    expect(status().state.reveal).toMatchObject({ passed: true });
  });

  test('a library reached from the Import view refreshes when a waiting exam lands', async () => {
    await study('builtin:mixed');
    const release = gate();
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    await c.openImport();
    // "Open library" in the Import view swaps the panel itself; the panel then says it's ready.
    await c.onPanelReady('library');
    const before = port.sent.filter((d) => d.view === 'library').length;
    release(VALID(1));
    await c.gradingIdle();
    expect(port.sent.filter((d) => d.view === 'library').length).toBeGreaterThan(before);
  });

  test('disconnected mid-cycle: waits with "connect a provider", grades once one is saved', async () => {
    await study('builtin:mixed');
    c.setSettings(WITHOUT);
    fake.replies.push(VALID(1));
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    await c.gradingIdle();
    expect(fake.calls).toBe(0);
    expect(status().waiting).toMatchObject({ error: 'not_configured', nextRetryAt: null });
    expect(waitingText(status().waiting!, clock.getTime())).toBe('Connect a provider to finish this exam');
    expect(trayTooltip(status(), clock)).toContain('waiting for results');
    c.setSettings(WITH);
    await c.gradingIdle();
    expect(fake.calls).toBe(1);
    expect(status().result).toMatchObject({ passed: true });
  });

  test('a waiting exam does not block: study another topic; its result lands quietly', async () => {
    await study('builtin:mixed');
    const release = gate();
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    expect(await c.helpMeStudy()).toBe('waiting');
    await study('builtin:plain');
    await answerAll(1);
    expect(status().waitingOthers).toBe(1);
    release(VALID(1));
    await c.gradingIdle();
    expect(status().result).toBeNull();
    expect(status().state.reveal).toBeNull();
    await c.openLibrary();
    await c.onPanelReady('library');
    const lib = port.last();
    expect(lib.view === 'library' && libraryRows(lib.entries).find((r) => r.source === 'builtin:mixed')?.results).toBe('new');
  });

  test('reset on a waiting topic drops the exam; a late reply changes nothing', async () => {
    await study('builtin:mixed');
    const release = gate();
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    await c.onLibraryAction({ kind: 'reset', source: 'builtin:mixed' });
    release(VALID(1));
    await c.gradingIdle();
    expect(await db.select('select * from exams')).toHaveLength(0);
    expect(status().waiting).toBeNull();
    expect(status().result).toBeNull();
  });

  describe('an open-only topic and no provider', () => {
    const essays = { name: 'essays', text: JSON.stringify(makeTopic({ autoCount: 0, openCount: 2, title: 'Essays' })) };
    const REFUSAL = '“Essays” has only open exercises: connect a provider to study it.';
    const lastLib = () => {
      const d = port.sent.filter((x) => x.view === 'library').at(-1)!;
      if (d.view !== 'library') throw new Error('no library');
      return d;
    };
    beforeEach(async () => {
      c = new StudyController(db, port, {
        rng: mulberry32(1), now: () => clock, dev: true, samples: [essays], onStatus: (s) => statuses.push(s), provider: () => fake,
      });
      c.setSettings(WITH);
      await c.start();
      await study('builtin:essays');
      c.setSettings(WITHOUT);
    });

    test('reset shows the refusal and unloads the topic', async () => {
      await c.onLibraryAction({ kind: 'reset', source: 'builtin:essays' });
      expect(lastLib().message).toBe(REFUSAL);
      expect(await repo.getActiveTopicId(db)).toBeNull();
      expect(await c.helpMeStudy()).toBe('no-topic');
    });

    test('help with no round left: tries to study, shows the refusal in the library', async () => {
      const id = (await repo.getActiveTopicId(db))!;
      await repo.resetTopic(db, id); // no round, topic still active (as an old DB could be)
      expect(await c.helpMeStudy()).toBe('no-topic');
      await c.onPanelReady('library');
      expect(lastLib().message).toBe(REFUSAL);
      expect(await repo.getActiveTopicId(db)).toBeNull();
    });

    test('help with no round left and a provider: a new round opens', async () => {
      c.setSettings(WITH);
      const id = (await repo.getActiveTopicId(db))!;
      await repo.resetTopic(db, id);
      expect(await c.helpMeStudy()).toBe('opened');
      expect(await repo.openCycleId(db, id)).not.toBeNull();
    });
  });

  test('retry from the library after a refused key', async () => {
    await study('builtin:mixed');
    fake.replies.push('bad_key');
    await answerAll();
    await c.gradingIdle();
    for (let i = 0; i < 4; i++) await tick();
    expect(status().waiting).toMatchObject({ error: 'bad_key', nextRetryAt: null });
    await c.openLibrary();
    await c.onPanelReady('library');
    const lib = port.last();
    const row = lib.view === 'library' ? libraryRows(lib.entries).find((r) => r.source === 'builtin:mixed') : undefined;
    expect(row).toMatchObject({ waiting: "Can't grade: the key was refused", waitingNeedsProvider: true });
    fake.replies.push(VALID(1));
    await c.onLibraryAction({ kind: 'retry', source: 'builtin:mixed' });
    await c.gradingIdle();
    expect(fake.calls).toBe(2);
    expect(status().result).toMatchObject({ passed: true });
  });

  test('retryGrading from the bubble', async () => {
    await study('builtin:mixed');
    fake.replies.push('server');
    await answerAll();
    await c.gradingIdle();
    for (let i = 0; i < 4; i++) await tick();
    fake.replies.push(VALID(1));
    await c.retryGrading();
    await c.gradingIdle();
    expect(status().result).toMatchObject({ passed: true });
  });

  test('restart resumes grading and phase', async () => {
    await study('builtin:mixed');
    gate(); // never released: the app quits with the request on its way
    await answerAll();
    await tick();
    fake = new FakeProvider();
    fake.replies.push(VALID(1));
    c = make(WITH);
    await c.start();
    await c.gradingIdle();
    expect(fake.calls).toBe(1);
    for (let i = 0; i < 4; i++) await tick();
    expect(status().result).toMatchObject({ passed: true });
    const n = await db.select<{ n: number }>("select count(*) as n from cycles where kind = 'retake'");
    expect(Number(n[0].n)).toBe(0);
  });

  test('restart with a failed exam: exactly one retake is built', async () => {
    await study('builtin:mixed');
    gate(); // never released: the app quits with the request on its way
    await answerAll();
    await tick();
    fake = new FakeProvider();
    fake.replies.push(VALID(0));
    c = make(WITH);
    await c.start();
    await c.gradingIdle();
    for (let i = 0; i < 4; i++) await tick();
    expect(status().result).toMatchObject({ passed: false });
    // A second launch after the reveal must not build another one.
    c = make(WITH);
    await c.start();
    await c.gradingIdle();
    for (let i = 0; i < 4; i++) await tick();
    const n = await db.select<{ n: number }>("select count(*) as n from cycles where kind = 'retake'");
    expect(Number(n[0].n)).toBe(1);
    expect(fake.calls).toBe(1);
  });

  test('the Provider button in the exercise panel opens the Provider view', async () => {
    c.setSettings(WITHOUT);
    await study('builtin:mixed');
    await c.helpMeStudy();
    await c.onPanelReady('exercise');
    await c.onExerciseAction({ kind: 'provider' });
    expect(port.opened.at(-1)).toBe('provider');
    expect(count(await states(), 'shown')).toBe(0);
  });

  test('re-saving the same provider after a refused key grades at once', async () => {
    await study('builtin:mixed');
    fake.replies.push('bad_key');
    await answerAll();
    await c.gradingIdle();
    for (let i = 0; i < 4; i++) await tick();
    expect(status().waiting).toMatchObject({ error: 'bad_key', nextRetryAt: null });
    fake.replies.push(VALID(1));
    c.setSettings({ ...WITH, provider: { ...PROVIDER } }); // same preset and model, new key in the keychain
    await c.providerSaved();
    await c.gradingIdle();
    expect(fake.calls).toBe(2);
    expect(status().result).toMatchObject({ passed: true });
  });

  test('other settings changes do not resend a stopped exam', async () => {
    await study('builtin:mixed');
    fake.replies.push('network');
    await answerAll();
    await c.gradingIdle();
    c.setSettings({ ...WITH, size: 3 });
    await c.gradingIdle();
    expect(fake.calls).toBe(1);
  });

  test('launch repair: the exam it creates sends llmFallback misses to the model', async () => {
    const fb = {
      name: 'fallback',
      text: JSON.stringify({
        format: 'moyus-desk/topic', version: 1, meta: { title: 'Fallback' },
        lessons: [{ id: 'l1', title: 'L', summary: 'S' }],
        exercises: [{ id: 's0', lesson: 'l1', type: 'short_text', grading: 'auto', difficulty: 1, prompt: 'Word?', explanation: 'E', llmFallback: true, answer: { accepted: ['yes'] } }],
      }),
    };
    const ctl = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: [fb], onStatus: (s) => statuses.push(s), provider: () => fake });
    ctl.setSettings(WITH);
    await ctl.start();
    await ctl.onLibraryAction({ kind: 'study', source: 'builtin:fallback' });
    await ctl.helpMeStudy();
    await ctl.onPanelReady('exercise');
    await ctl.onExerciseAction({ kind: 'submit', answer: { text: 'yep' } });
    await ctl.gradingIdle();
    // As if the app had crashed before saving the exam.
    await db.execute('delete from exam_items');
    await db.execute('delete from exams');
    const again = new StudyController(db, port, { rng: mulberry32(1), now: () => clock, dev: true, samples: [fb], onStatus: (s) => statuses.push(s), provider: () => fake });
    again.setSettings(WITH);
    await again.start();
    await again.gradingIdle();
    const [it] = await db.select<{ pending: number }>("select pending from exam_items where exercise_id = 's0'");
    expect(Number(it.pending)).toBe(1);
  });

  test('launch: a graded exam left unrevealed by a crash is revealed even when another exam runs', async () => {
    await study('builtin:mixed');
    const release = gate();
    await answerAll();
    for (let i = 0; i < 4; i++) await tick();
    const [mixedExam] = await repo.waitingExams(db);
    // Grades saved, then the app died before the reveal.
    await repo.saveModelGrades(db, mixedExam.id, [{ exerciseId: 'o0', score: 1, passed: true, pending: false, feedback: null, points: [1] }]);
    await study('builtin:plain');
    await answerAll(); // plain's exam phase starts
    void release;
    fake = new FakeProvider();
    c = make(WITH);
    await c.start();
    expect((await repo.examRow(db, mixedExam.id))!.revealedAt).not.toBeNull();
  });
});

describe('StudyController: wardrobe', () => {
  const clock = new Date(2026, 11, 6, 10);
  let dressed: Worn[];
  let tried: (string | undefined)[];
  let statuses: CompanionStatus[];
  const own = (id: string, equipped = 0, at = clock) =>
    db.execute('insert into inventory (item_id, owned_at, equipped) values ($1, $2, $3)', [id, at.toISOString(), equipped]);
  async function make() {
    dressed = [];
    tried = [];
    statuses = [];
    c = new StudyController(db, port, {
      rng: mulberry32(1), now: () => clock, dev: true,
      onDress: (w, t) => { dressed.push(w); tried.push(t); }, onStatus: (s) => statuses.push(s),
    });
    await c.start();
  }
  const payload = (): WardrobePayload => {
    const d = port.last();
    if (d.view !== 'wardrobe') throw new Error(`not wardrobe: ${d.view}`);
    return d.payload;
  };
  async function openW() {
    await c.openWardrobe();
    await c.onPanelReady('wardrobe');
  }

  beforeEach(async () => {
    db = openTestDb();
    port = new FakePort();
  });

  test('start dresses with saved worn items', async () => {
    await own('beanie', 1);
    await make();
    expect(dressed.at(-1)).toEqual({ head: 'beanie' });
  });

  test('a new unlock lights the dot; opening the Wardrobe clears it', async () => {
    await own('grad_cap');
    await make();
    expect(statuses.at(-1)!.wardrobeNew).toBe(true);
    await openW();
    expect(port.opened.at(-1)).toBe('wardrobe');
    expect(statuses.at(-1)!.wardrobeNew).toBe(false);
    // the cards keep the mark for this visit
    expect(payload().slots.head.find((x) => x.id === 'grad_cap')!.isNew).toBe(true);
  });

  test('try shows Moyu and dresses saved + tried; same try again restores', async () => {
    await own('hair_bob', 1);
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    expect(port.shown).toBe(1);
    expect(dressed.at(-1)).toEqual({ hair: 'hair_bob', head: 'beanie' });
    expect(payload().trying).toBe('beanie');
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    expect(dressed.at(-1)).toEqual({ hair: 'hair_bob' });
    expect(payload().trying).toBeNull();
  });

  test('the dress after a try that puts an item on names its slot; other dresses name none', async () => {
    await own('mug');
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'mug' });
    expect(tried.at(-1)).toBe('deskAction');
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    expect(tried.at(-1)).toBe('head');
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' }); // takes the try-on off
    expect(tried.at(-1)).toBeUndefined();
    await c.onWardrobeAction({ kind: 'try', id: 'mug' });
    await c.onWardrobeAction({ kind: 'putBack' });
    expect(tried.at(-1)).toBeUndefined();
    await c.onWardrobeAction({ kind: 'wear', id: 'mug' });
    expect(tried.at(-1)).toBeUndefined();
    expect(dressed.at(-1)).toEqual({ deskAction: 'mug' });
    await c.onWardrobeAction({ kind: 'takeOff', slot: 'deskAction' });
    expect(tried.at(-1)).toBeUndefined();
  });

  test('a coming-soon item cannot be tried', async () => {
    await make();
    await openW();
    const n = dressed.length;
    await c.onWardrobeAction({ kind: 'try', id: 'tea_set' });
    expect(dressed.length).toBe(n);
  });

  test('put back restores', async () => {
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    await c.onWardrobeAction({ kind: 'putBack' });
    expect(dressed.at(-1)).toEqual({});
    expect(payload().trying).toBeNull();
  });

  test('panel closed restores', async () => {
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    port.panelOpen = false;
    await c.onPanelClosed();
    expect(dressed.at(-1)).toEqual({});
  });

  test('try another head item, put back, close: the worn item stays saved', async () => {
    await own('beanie', 1);
    await own('grad_cap');
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'grad_cap' });
    await c.onWardrobeAction({ kind: 'putBack' });
    port.panelOpen = false;
    await c.onPanelClosed();
    expect(await wornItems(db)).toEqual({ head: 'beanie' });
    expect(dressed.at(-1)).toEqual({ head: 'beanie' });
  });

  test('a try that arrives after the panel closed is ignored', async () => {
    await make();
    await openW();
    port.panelOpen = false;
    await c.onPanelClosed();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    expect(dressed.at(-1)).toEqual({});
    expect(port.shown).toBe(0);
  });

  test('opening the library restores', async () => {
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    await c.openLibrary();
    expect(dressed.at(-1)).toEqual({});
  });

  test('buy ok: saved worn, dressed, balance in payload', async () => {
    await make();
    await addDevPoints(db, 100, clock);
    await openW();
    await c.onWardrobeAction({ kind: 'try', id: 'beanie' });
    await c.onWardrobeAction({ kind: 'buy', id: 'beanie' });
    expect(await wornItems(db)).toEqual({ head: 'beanie' });
    expect(dressed.at(-1)).toEqual({ head: 'beanie' });
    expect(payload()).toMatchObject({ balance: 50, trying: null });
    expect(payload().message).toBeUndefined();
  });

  test('buy when poor: message, nothing saved', async () => {
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'buy', id: 'beanie' });
    expect(payload().message).toBe('Not enough ★ yet.');
    expect(await wornItems(db)).toEqual({});
  });

  test('wear and take off save and dress', async () => {
    await own('beanie');
    await make();
    await openW();
    await c.onWardrobeAction({ kind: 'wear', id: 'beanie' });
    expect(await wornItems(db)).toEqual({ head: 'beanie' });
    expect(dressed.at(-1)).toEqual({ head: 'beanie' });
    await c.onWardrobeAction({ kind: 'takeOff', slot: 'head' });
    expect(await wornItems(db)).toEqual({});
    expect(dressed.at(-1)).toEqual({});
    expect(payload().slots.head.find((x) => x.id === 'beanie')!.state).toEqual({ kind: 'wear' });
  });
});

describe('series parts', () => {
  const partText = (p: number) =>
    JSON.stringify({ ...makeTopic({ autoCount: 3, openCount: 0, title: `Solar system ${p}: part` }), series: { id: 's1', part: p, of: 2 } });
  const lastLib = () => {
    const d = port.sent.filter((x) => x.view === 'library').at(-1)!;
    if (d.view !== 'library') throw new Error('no library');
    return d;
  };
  const idOf = async (source: string) => (await repo.listTopics(db)).find((t) => t.source === source)?.id ?? null;
  async function passed(topicId: string) {
    const cyc = await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, 'first', 'x')", [topicId]);
    await db.execute("insert into exams (cycle_id, status, score, passed, revealed_at) values ($1, 'done', 1, 1, 'now')", [cyc.lastInsertId]);
  }
  beforeEach(() => {
    port.files = [{ name: 'part1.json', text: partText(1) }, { name: 'part2.json', text: partText(2) }];
  });

  test('study refuses a locked part with the message', async () => {
    await c.onLibraryAction({ kind: 'study', source: 'part1.json' });
    const active = await repo.getActiveTopicId(db);
    await c.onLibraryAction({ kind: 'study', source: 'part2.json' });
    expect(lastLib().message).toBe('Pass part 1 of “Solar system” first.');
    expect(await repo.getActiveTopicId(db)).toBe(active);
    expect(await idOf('part2.json')).toBeNull();
  });

  test('after part 1 passes, part 2 can be studied', async () => {
    await c.onLibraryAction({ kind: 'study', source: 'part1.json' });
    await passed((await idOf('part1.json'))!);
    await c.onLibraryAction({ kind: 'study', source: 'part2.json' });
    expect(lastLib().message).toBeUndefined();
    expect(await repo.getActiveTopicId(db)).toBe(await idOf('part2.json'));
  });

  test('reset of an opened part keeps it studyable', async () => {
    // Part 2 was opened earlier (e.g. while part 1's file was missing); part 1 never passed.
    const id = await repo.studyTopic(db, { source: 'part2.json', hash: 'h', topic: JSON.parse(partText(2)) }, new Date(2026, 10, 22, 10), mulberry32(1));
    await c.onLibraryAction({ kind: 'reset', source: 'part2.json' });
    expect(lastLib().message).toBeUndefined();
    expect(await repo.getActiveTopicId(db)).toBe(id);
    expect(await repo.openCycleId(db, id)).not.toBeNull();
  });

  test('the library payload carries the series group', async () => {
    await c.onLibraryAction({ kind: 'rescan' });
    expect(lastLib().entries.some((e) => e.kind === 'series' && e.title === 'Solar system')).toBe(true);
  });
});
