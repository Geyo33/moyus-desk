// Companion-side glue: menu commands, panel events and activity ticks → repository → panel data.
// Runs in the companion window (the one owner of study state). Tauri is reached only through Port.
import { ACTIVE_WINDOW_MS, BUBBLE_TIMEOUT_MS, EXAM_SAVE_MS, NOTED_MS, RESULT_STATE_MS, TRIGGER_SAVE_MS } from '../config';
import { DozeTracker } from './doze';
import { examDurationMs, examPct, isFastExam, stepExam } from './exam';
import type { Db } from '../db/db';
import type { ExerciseAction, LibraryAction, PanelData, PanelView, ResultsAction, WardrobeAction } from '../panel/protocol';
import type { Slot } from '../companion/items';
import { itemById } from '../shop/catalog';
import * as shop from '../shop/shop';
import { buildWardrobe } from '../shop/wardrobe';
import { buildResults } from './results';
import type { ExamSummary } from '../topics/library';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { decodeTopic } from '../topics/encode';
import { buildLibrary, studyRefusal, toCandidate, type Candidate, type LibraryEntry, type TopicFile } from '../topics/library';
import { getDraft } from '../topics/draftRepo';
import { DEV_ONLY_SOURCES, DEV_SAMPLES, SAMPLES, type Sample } from '../topics/samples';
import type { AutoType, Topic } from '../topics/schema';
import { playable, type Rng } from './cycle';
import { Grader, type Landed } from './grader';
import type { LLMProvider } from '../providers/types';
import { toPayload, type ExercisePayload } from './present';
import * as repo from './repo';
import { trayTooltip, type CompanionStatus, type WaitingInfo } from './status';
import { dndUntil, intervalMs, step, tickGapMs, type Prev, type TickInput, type TriggerState } from './trigger';
import { localDate } from './dates';
import { addDevPoints, backPay, balance, bonusFor, milestoneCounts, unlockedBy } from '../rewards/ledger';

export type Port = {
  openPanel(view: PanelView): Promise<void>;
  closePanel(): Promise<void>;
  send(data: PanelData): Promise<void>;
  listTopicFiles(): Promise<TopicFile[]>;
  openTopicsFolder(): Promise<void>;
  /** Shows and focuses the panel as it is, without reloading it. */
  focusPanel(): Promise<void>;
  /** Whether a panel window exists now (not one that is closing). */
  isPanelOpen(): Promise<boolean>;
  playChime(): Promise<void>;
  setTrayStatus(text: string): Promise<void>;
  /** Shows the companion window if it was hidden to the tray. */
  showCompanion(): Promise<void>;
};

type Current =
  | { mode: 'cycle'; item: repo.CycleItem; payload: ExercisePayload }
  | { mode: 'dev'; payload: ExercisePayload };

/** The question bubble: its item is the one `shown` item while it is up. */
type Bubble = { topicId: string; item: repo.CycleItem; lessonTitle: string; seenMs: number };

/** 'exam': the exam is running. 'completed': the active topic is passed (the library opens).
 *  'waiting': the active topic's exam waits for its grades. */
export type HelpResult = 'opened' | 'no-topic' | 'done' | 'exam' | 'completed' | 'waiting';

/** Views that can hold work not saved yet: a pasted topic, a form, a key, a sign-in. */
const UNSAVED_VIEWS: readonly PanelView[] = ['import', 'create', 'provider'];

const NOTHING = 'Nothing to study right now.';
const NO_RESULTS = 'No results yet.';
const BUY_REFUSED = {
  owned: 'You already have it.',
  poor: 'Not enough ★ yet.',
  'not-for-sale': "That one isn't for sale.",
} as const;

export const SAVE_FAILED = "Couldn't save that. Try again.";
export const EXAM_FAILED = "Couldn't start the exam. Try Help me study again.";

function lessonTitleOf(topic: Topic, exerciseId: string): string {
  const ex = topic.exercises.find((e) => e.id === exerciseId);
  return topic.lessons.find((l) => l.id === ex?.lesson)?.title ?? topic.meta.title;
}

export class StudyController {
  private rng: Rng;
  private now: () => Date;
  private dev: boolean;
  private samples: Sample[];
  private builtins: Candidate[] | null = null;
  /** Ids of stored dev-only topics a release build hides (rows never change source, so cached). */
  private hidden: Set<string> | null = null;
  private candidates = new Map<string, Candidate>();
  /** The exercise in the panel. Never at the same time as a bubble (one shown item). */
  private current: Current | null = null;
  private bubble: Bubble | null = null;
  private libraryMessage: string | undefined;
  /** The last folder scan's error; shown with every library send while it holds. */
  private scanError: string | undefined;
  /** The view the panel window shows, or null when it is closed. */
  private panelView: PanelView | null = null;
  /** Entry points run one at a time, in arrival order: menu clicks and panel events can't interleave. */
  private queue: Promise<unknown> = Promise.resolve();
  private onError: (message: string) => void;
  private onStatus: (s: CompanionStatus) => void;
  private onStudyTime: (d: { studyMs: number; intervalMs: number }) => void;
  private settings: Settings = { ...DEFAULT_SETTINGS };
  private menuOpen = false;
  private trigger: TriggerState | null = null;
  private prev: Prev = null;
  private lastSave = 0;
  /** The trigger state as last written, to save only when it changed. */
  private lastSaved = '';
  /** Queued items of the active topic, as of the last status (ticks read it, not the DB). */
  private queued = 0;
  private lastTray: string | null = null;
  /** The exam whose phase is running; `savedMs` / `savedAt` = last write of its progress. */
  private exam: { row: repo.ExamRow; savedMs: number; savedAt: number } | null = null;
  /** The reveal this session (companion shows passed / failed for a moment). */
  private reveal: { passed: boolean; at: number } | null = null;
  /** Whether the companion dozes (see doze.ts). */
  private doze = new DozeTracker();
  /** No input for ACTIVE_WINDOW_MS while it could sleep: reads drowsily (study time doesn't build). */
  private drowsy = false;
  /** An active topic with an open cycle, as of the last status (drowsy only shows then). */
  private hasCycle = false;
  private notedAt: number | null = null;
  /** The active topic's unseen result, as of the last status (ticks read it, not the DB). */
  private result: repo.ExamRow | null = null;
  /** The exam the results view shows. */
  private resultsExamId: number | null = null;
  /** Sends pending exam items to the model (outside the serial queue). */
  private grader: Grader;
  private provider: () => LLMProvider | null;
  /** The active topic has a waiting exam, as of the last status (ticks read it, not the DB). */
  private waitingActive = false;
  /**
   * What Moyu should wear now (saved + try-on); the page applies it. `tried`: the slot a Wardrobe
   * try-on just put an item on (the page plays a desk item's moment).
   */
  private onDress: (worn: shop.Worn, tried?: Slot) => void;
  /** The Wardrobe's try-on, cleared when the Wardrobe closes. */
  private tryOn: { slot: Slot; id: string } | null = null;
  /** Items marked "new" in this Wardrobe visit (the seen time moved on when it opened). */
  private wardrobeNewIds: string[] = [];
  private onTopicStarted: (source: string) => void;
  /** The first-launch intro is running: no asks, no study time, no dozing. */
  private intro = false;
  /** A message for the next Wardrobe payload (a refused buy). */
  private wardrobeMessage: string | undefined;

  constructor(
    private db: Db,
    private port: Port,
    opts: {
      rng?: Rng;
      now?: () => Date;
      dev?: boolean;
      samples?: Sample[];
      onError?: (message: string) => void;
      onStatus?: (s: CompanionStatus) => void;
      /** Dev bar: study time and interval after every tick. */
      onStudyTime?: (d: { studyMs: number; intervalMs: number }) => void;
      /** The provider grading goes to now (built from settings); null = none connected. */
      provider?: () => LLMProvider | null;
      onDress?: (worn: shop.Worn, tried?: Slot) => void;
      /** A topic became the active one (library, import, startTopic). Called without waiting. */
      onTopicStarted?: (source: string) => void;
    } = {},
  ) {
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? (() => new Date());
    this.dev = opts.dev ?? false;
    // dev builds also get the 5-exercise quick-check topic
    this.samples = opts.samples ?? (this.dev ? [...SAMPLES, ...DEV_SAMPLES] : SAMPLES);
    this.onError = opts.onError ?? ((m) => console.error(m));
    this.onStatus = opts.onStatus ?? (() => {});
    this.onStudyTime = opts.onStudyTime ?? (() => {});
    this.provider = opts.provider ?? (() => null);
    this.onDress = opts.onDress ?? (() => {});
    this.onTopicStarted = opts.onTopicStarted ?? (() => {});
    this.grader = new Grader(db, {
      provider: () => (this.hasProvider ? this.provider() : null),
      now: () => this.now(),
      serial: (f) => this.serial(f),
      onStart: () => this.emitStatus(),
      onLanded: (l) => this.onLanded(l),
      skipTopics: () => this.hiddenIds(),
    });
  }

  /** A provider is saved in settings: open exercises enter cycles and are graded by the model. */
  private get hasProvider(): boolean {
    return this.settings.provider !== null;
  }

  /** Tests: resolves once no grading request is in flight and its result is saved. */
  async gradingIdle(): Promise<void> {
    await this.serial(async () => {}); // queued work (a kick from setSettings) first
    await this.grader.idle();
    await this.serial(async () => {});
  }

  /** A provider was saved (even unchanged, e.g. a new key): every ungraded exam tries again now. */
  providerSaved(): Promise<void> {
    return this.serial(async () => {
      if (!this.hasProvider) return;
      await this.grader.kick();
      this.grader.poll();
      await this.emitStatus();
    });
  }

  /** Retry now (waiting bubble): that exam, or the active topic's waiting exam. */
  retryGrading(examId?: number): Promise<void> {
    return this.serial(async () => {
      await this.wakeForUse();
      const id = examId ?? (await this.activeWaiting())?.id;
      if (id === undefined) return;
      await this.grader.kick(id);
      this.grader.poll();
      await this.emitStatus();
    });
  }

  /** The active topic's waiting exam, if any. */
  private async activeWaiting(): Promise<repo.ExamRow | null> {
    const id = await this.activeTopicId();
    return id ? ((await repo.waitingExams(this.db)).find((e) => e.topicId === id) ?? null) : null;
  }

  /** A grading attempt was saved (inside serial). Grades for a waiting exam reveal it now. */
  private async onLanded(l: Landed) {
    if (l.graded && l.wasWaiting) {
      const row = await repo.examRow(this.db, l.examId);
      if (row && !row.revealedAt) {
        const now = this.now();
        await repo.revealExam(this.db, row.id, now, this.rng, this.hasProvider);
        // The passed/failed moment only for the topic on screen; others show "Results (new)".
        if (row.topicId === (await this.activeTopicId())) this.reveal = { passed: row.passed, at: now.getTime() };
      }
    }
    await this.emitStatus();
    if (this.panelView === 'library') await this.sendLibrary(false);
  }

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const run = this.queue.then(f);
    this.queue = run.catch(() => {});
    return run;
  }

  /** At launch: an item left shown by a crash or quit goes back to the cycle; trigger state loads. */
  start(): Promise<void> {
    return this.serial(async () => {
      await repo.releaseShown(this.db);
      // Exam repairs: an exam saved without items is graded again; a fully answered cycle with no
      // exam gets one; a running exam resumes from its saved progress (or ends now if complete).
      // A failure here is reported and the launch goes on (the trigger must still load).
      try {
        await repo.dropExamsWithoutItems(this.db);
        const activeId = await this.activeTopicId();
        const cycleId = activeId ? await repo.answeredCycleWithoutExam(this.db, activeId) : null;
        if (cycleId !== null) await repo.createExam(this.db, cycleId, this.now(), { modelGrading: this.hasProvider });
        const found = await repo.runningExam(this.db);
        const running = found && (await this.visibleExams([found]))[0];
        if (running) {
          this.exam = { row: running, savedMs: running.examMs, savedAt: this.now().getTime() };
          // Phase over, or a reveal that already started (its cycle is finished): finish it now.
          const done = running.examMs >= this.examDuration(running) || (await repo.isCycleFinished(this.db, running.cycleId));
          if (done) await this.endExam();
        }
        // Any other unrevealed exam is left over from a crash (only one phase runs at a time):
        // graded ones are revealed now, ungraded ones wait.
        for (const x of await this.visibleExams(await repo.unrevealedExams(this.db))) {
          if (this.exam?.row.id === x.id || x.status === 'waiting') continue;
          if (x.status === 'done') await repo.revealExam(this.db, x.id, this.now(), this.rng, this.hasProvider);
          else await repo.setWaiting(this.db, x.id);
        }
        // Passed exams revealed before points existed (or a crash leftover) are paid once; milestones catch up.
        await backPay(this.db, this.now());
        await shop.repairPurchases(this.db, this.now());
        // Ungraded exams try again at once; the backoff starts over at each launch.
        await this.grader.restart();
        this.grader.poll();
      } catch (e) {
        console.error(e);
        this.onError(EXAM_FAILED);
      }
      const now = this.now();
      this.trigger = await repo.loadTrigger(this.db, now);
      this.lastSave = now.getTime();
      this.lastSaved = JSON.stringify(this.trigger);
      await this.dress();
      await this.emitStatus();
    });
  }

  setSettings(s: Settings): void {
    const before = JSON.stringify(this.settings.provider);
    this.settings = s;
    // A provider saved (or changed): every ungraded exam tries again now, backoff from the start.
    if (s.provider && JSON.stringify(s.provider) !== before) {
      this.serial(async () => {
        await this.grader.kick();
        this.grader.poll();
        await this.emitStatus();
      }).catch(console.error);
    }
  }

  /** The first-launch intro runs (true) or is over: while it runs, nothing asks and study time doesn't build. */
  setIntro(on: boolean): void {
    this.intro = on;
  }

  /** Makes `source` the active topic, as the library's Study this does; the refusal text, or null. */
  startTopic(source: string): Promise<string | null> {
    return this.serial(async () => {
      const r = await this.study(source);
      await this.emitStatus();
      return r;
    });
  }

  /**
   * Asks the active topic's next question now, as the usual bubble, instead of after the timer
   * (end of the first launch). Counts as an ask. False when nothing could be asked: no topic, no
   * pending item, or a bubble, exam, result, waiting exam or exercise already up.
   */
  askNow(): Promise<boolean> {
    return this.serial(async () => {
      if (this.bubble || this.result || this.exam || this.waitingActive || this.panelView === 'exercise' || !this.trigger) return false;
      const active = await this.activeTopic();
      if (!active) return false;
      const now = this.now();
      await repo.repairEmptyCycle(this.db, active.id, now, this.rng, this.hasProvider);
      const item = await repo.nextPending(this.db, active.id);
      if (!item) return false;
      await repo.markShown(this.db, item);
      this.bubble = { topicId: active.id, item, lessonTitle: lessonTitleOf(active.topic, item.exerciseId), seenMs: 0 };
      const today = localDate(now);
      const t = this.trigger.pushDate === today ? this.trigger : { ...this.trigger, pushesToday: 0, pushDate: today };
      this.trigger = { ...t, studyMs: 0, pushesToday: t.pushesToday + 1 };
      await this.saveTrigger(now);
      this.doze.wake();
      if (this.settings.soundCue) await this.port.playChime().catch(console.error);
      await this.emitStatus();
      return true;
    });
  }

  /**
   * Runs f while no exercise is open, no exam runs and no view with unsaved work shows; meanwhile no menu command, answer or tick can
   * start one (the updater closes the app in f). False: busy, f wasn't run.
   */
  whenFree(f: () => Promise<void>): Promise<boolean> {
    return this.serial(async () => {
      if (this.current || this.exam || (this.panelView && UNSAVED_VIEWS.includes(this.panelView))) return false;
      await f();
      return true;
    });
  }

  /** The menu covers the bubble: its timeout pauses while the menu is open. */
  setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    // Using the companion wakes it.
    if (open && this.doze.wake()) this.serial(() => this.emitStatus()).catch(console.error);
  }

  /** Menu and tray actions are using the companion: they wake it. Call inside serial(). */
  private async wakeForUse() {
    if (this.doze.wake()) await this.emitStatus();
  }

  /** A click on the dozing companion's face. */
  wakeUp(): Promise<void> {
    return this.serial(async () => {
      if (this.doze.wake()) await this.emitStatus();
    });
  }

  helpMeStudy(): Promise<HelpResult> {
    return this.serial(() => this.doHelpMeStudy());
  }

  openLibrary(): Promise<void> {
    return this.serial(() => this.open('library'));
  }

  openImport(): Promise<void> {
    return this.serial(() => this.open('import'));
  }

  openCreate(): Promise<void> {
    return this.serial(() => this.open('create'));
  }

  openSettings(): Promise<void> {
    return this.serial(() => this.open('settings'));
  }

  openProvider(): Promise<void> {
    return this.serial(() => this.open('provider'));
  }

  tryType(type: AutoType): Promise<void> {
    return this.serial(() => this.doTryType(type));
  }

  /** Dev: 100 free points. Returns the new balance. */
  devAddPoints(): Promise<number> {
    return this.serial(() => addDevPoints(this.db, 100, this.now()));
  }

  openWardrobe(): Promise<void> {
    return this.serial(async () => {
      this.wardrobeNewIds = shop.newItemIds(await shop.ownedItems(this.db), await shop.getSeenAt(this.db));
      await shop.setSeenAt(this.db, this.now());
      await this.open('wardrobe');
    });
  }

  onWardrobeAction(a: WardrobeAction): Promise<void> {
    return this.serial(() => this.doWardrobeAction(a));
  }

  onPanelReady(view: PanelView): Promise<void> {
    return this.serial(() => this.doPanelReady(view));
  }

  onExerciseAction(a: ExerciseAction): Promise<void> {
    return this.serial(() => this.doExerciseAction(a));
  }

  onLibraryAction(a: LibraryAction): Promise<void> {
    return this.serial(() => this.doLibraryAction(a));
  }

  /** Opens the results view: that exam, or the active topic's unseen result. */
  openResults(examId?: number): Promise<void> {
    return this.serial(() => this.doOpenResults(examId));
  }

  onResultsAction(a: ResultsAction): Promise<void> {
    return this.serial(async () => {
      if (a.kind === 'close') {
        this.panelView = null;
        await this.port.closePanel();
        return;
      }
      this.resultsExamId = a.examId;
      await this.markSeen(a.examId);
      await this.sendResults();
      await this.emitStatus();
    });
  }

  onTick(t: TickInput): Promise<void> {
    return this.serial(() => this.doTick(t));
  }

  bubbleAction(kind: 'help' | 'later' | 'skip'): Promise<void> {
    return this.serial(() => this.doBubbleAction(kind));
  }

  /** Opens the oldest queued item of the active topic. */
  openQueue(): Promise<void> {
    return this.serial(() => this.doOpenQueue());
  }

  setDnd(kind: 'hour' | 'tomorrow' | 'off'): Promise<void> {
    return this.serial(() => this.doSetDnd(kind));
  }

  /** The panel window is gone (× or after an action): a shown item goes back to the cycle. */
  onPanelClosed(): Promise<void> {
    return this.serial(async () => {
      // A late event from a window that was closing while a new panel opened: the new one stays.
      if (await this.port.isPanelOpen()) return;
      this.panelView = null;
      await this.leaveExercise();
      await this.endTryOn();
      await this.emitStatus();
    });
  }

  /** Stored topics a release build must not show: dev-only rows left by a dev build. */
  private async hiddenIds(): Promise<Set<string>> {
    if (this.dev) return new Set();
    this.hidden ??= new Set((await repo.listTopics(this.db)).filter((s) => DEV_ONLY_SOURCES.includes(s.source)).map((s) => s.id));
    return this.hidden;
  }

  /** The stored active topic, or null when it's hidden in this build. */
  private async activeTopicId(): Promise<string | null> {
    const id = await repo.getActiveTopicId(this.db);
    return id !== null && (await this.hiddenIds()).has(id) ? null : id;
  }

  /** Exam rows of topics this build shows. */
  private async visibleExams(rows: repo.ExamRow[]): Promise<repo.ExamRow[]> {
    const hidden = await this.hiddenIds();
    return rows.filter((r) => !hidden.has(r.topicId));
  }

  private async activeTopic(): Promise<{ id: string; topic: Topic } | null> {
    const id = await this.activeTopicId();
    const topic = id ? await repo.getTopic(this.db, id) : null;
    return id && topic ? { id, topic } : null;
  }

  private async doHelpMeStudy(): Promise<HelpResult> {
    await this.wakeForUse();
    if (this.exam) return 'exam';
    if (this.bubble) {
      await this.doBubbleAction('help');
      return 'opened';
    }
    if (this.result) {
      await this.doOpenResults(this.result.id);
      return 'opened';
    }
    const active = await this.activeTopic();
    if (!active) {
      await this.open('library');
      return 'no-topic';
    }
    await repo.repairEmptyCycle(this.db, active.id, this.now(), this.rng, this.hasProvider);
    let item = await repo.nextItem(this.db, active.id);
    if (!item) {
      const open = await repo.openCycleId(this.db, active.id);
      if (open !== null) {
        // Every item answered but no exam (its start failed earlier): try again.
        await this.maybeStartExam(open);
        if (this.exam) {
          await this.emitStatus();
          return 'exam';
        }
        if (await this.activeWaiting()) return 'waiting';
        return 'done';
      }
      if ((await repo.topicStatus(this.db, active.id)) === 'completed') {
        await this.open('library');
        return 'completed';
      }
      // No round at all (e.g. an old DB): start one as Study does, or say why it can't.
      const source = (await repo.listTopics(this.db)).find((s) => s.id === active.id)?.source;
      const refusal = source ? await this.study(source) : null;
      item = refusal ? null : await repo.nextItem(this.db, active.id);
      if (!item) {
        if (refusal) await this.unload(); // as a refused reset: Moyu idles
        this.libraryMessage = refusal ?? undefined;
        await this.open('library');
        return 'no-topic';
      }
    }
    // Same item again (pressed twice): keep the payload so the shuffle doesn't change.
    const same = this.current?.mode === 'cycle' && this.current.item.cycleId === item.cycleId && this.current.item.exerciseId === item.exerciseId;
    // Only when the window is really there: right after × it may be gone before panel-closed is handled.
    if (same && this.panelView === 'exercise' && (await this.port.isPanelOpen())) {
      // Already on screen: just bring it forward, so a half-typed answer survives.
      await this.port.focusPanel();
      return 'opened';
    }
    if (!same) await this.showItem(active.topic, item);
    else {
      await repo.markShown(this.db, item);
      await this.showPanel('exercise');
    }
    await this.emitStatus();
    return 'opened';
  }

  /** Makes `item` the panel's exercise and opens the panel on it. */
  private async showItem(topic: Topic, item: repo.CycleItem) {
    const payload = toPayload(topic, item.exerciseId, item.variantIndex, 'cycle', this.rng);
    payload.openLeftOut = this.hasProvider ? 0 : topic.exercises.filter((e) => e.type === 'open').length;
    this.current = { mode: 'cycle', item, payload };
    await repo.markShown(this.db, item);
    await this.showPanel('exercise');
  }

  /** Leaves any exercise on screen (back to the cycle) and shows another view. The bubble stays. */
  private async open(view: 'library' | 'settings' | 'provider' | 'wardrobe' | 'import' | 'create') {
    await this.leaveExercise();
    await this.showPanel(view);
    // Leaving a queued exercise puts it back in the queue: keep the count ticks use in step.
    await this.emitStatus();
  }

  private async showPanel(view: PanelView) {
    if (view !== 'wardrobe') await this.endTryOn();
    try {
      await this.port.openPanel(view);
      this.panelView = view;
      this.doze.wake(); // the caller emits the status
    } catch (e) {
      // No window, so no panel-closed will come: put a shown item back now.
      this.panelView = null;
      await this.leaveExercise();
      throw e;
    }
  }

  /** Dev only: any exercise or variant of that type from the samples; nothing is saved. */
  private async doTryType(type: AutoType): Promise<void> {
    await this.dropBubble();
    await this.leaveExercise();
    const pool: { topic: Topic; id: string; variant: number }[] = [];
    for (const c of await this.builtinCandidates()) {
      const topic = c.validation.topic;
      for (const e of topic?.exercises ?? []) {
        if (e.type !== type) continue;
        for (let v = 0; v <= e.variants.length; v++) pool.push({ topic: topic!, id: e.id, variant: v });
      }
    }
    await this.emitStatus();
    if (!pool.length) {
      // Nothing to show: don't leave the old exercise on screen.
      if (this.panelView === 'exercise') {
        this.panelView = null;
        await this.port.closePanel();
      }
      return;
    }
    const pick = pool[Math.floor(this.rng() * pool.length)];
    this.current = { mode: 'dev', payload: toPayload(pick.topic, pick.id, pick.variant, 'dev', this.rng) };
    await this.showPanel('exercise');
  }

  private async doPanelReady(view: PanelView): Promise<void> {
    // A view can swap the panel itself (Import → Open library, Settings → Provider): follow it.
    this.panelView = view;
    if (view === 'exercise') {
      await this.port.send(this.current ? { view: 'exercise', payload: this.current.payload } : { view: 'empty', message: NOTHING });
    } else if (view === 'library') {
      await this.sendLibrary();
    } else if (view === 'results') {
      await this.sendResults();
    } else if (view === 'wardrobe') {
      await this.sendWardrobe();
    }
  }

  /** Tells the page what Moyu wears: the saved items, with the try-on over its slot. */
  private async dress(tried?: Slot) {
    const worn = await shop.wornItems(this.db);
    if (this.tryOn) worn[this.tryOn.slot] = this.tryOn.id;
    this.onDress(worn, tried);
  }

  private async endTryOn() {
    if (!this.tryOn) return;
    this.tryOn = null;
    await this.dress();
  }

  private async sendWardrobe() {
    const message = this.wardrobeMessage;
    this.wardrobeMessage = undefined;
    const payload = buildWardrobe({
      balance: await balance(this.db),
      owned: await shop.ownedItems(this.db),
      worn: await shop.wornItems(this.db),
      newIds: this.wardrobeNewIds,
      counts: await milestoneCounts(this.db),
      trying: this.tryOn?.id ?? null,
      message,
    });
    await this.port.send({ view: 'wardrobe', payload });
  }

  private async doWardrobeAction(a: WardrobeAction): Promise<void> {
    // A late click from a Wardrobe that has closed or given way to another view.
    if (this.panelView !== 'wardrobe') return;
    let tried: Slot | undefined;
    if (a.kind === 'try') {
      const item = itemById(a.id);
      if (!item || item.status === 'soon') return;
      if (this.tryOn?.id === a.id) this.tryOn = null;
      else {
        this.tryOn = { slot: item.slot, id: item.id };
        tried = item.slot;
        await this.port.showCompanion().catch(console.error);
      }
    } else if (a.kind === 'putBack') {
      this.tryOn = null;
    } else if (a.kind === 'buy') {
      const r = await shop.buyItem(this.db, a.id, this.now());
      if (r === 'ok') this.tryOn = null;
      else this.wardrobeMessage = BUY_REFUSED[r];
    } else {
      const slot = a.kind === 'takeOff' ? a.slot : itemById(a.id)?.slot;
      if (!slot) return;
      await shop.setWorn(this.db, slot, a.kind === 'wear' ? a.id : null);
      if (this.tryOn?.slot === slot) this.tryOn = null;
    }
    await this.dress(tried);
    await this.sendWardrobe();
    await this.emitStatus();
  }

  private async doOpenResults(examId?: number) {
    const id = examId ?? this.result?.id;
    if (id === undefined) return;
    this.resultsExamId = id;
    await this.markSeen(id);
    await this.leaveExercise();
    await this.showPanel('results');
    await this.emitStatus();
  }

  /** First opening of a revealed exam's results. For the active topic, study time restarts at 0. */
  private async markSeen(examId: number) {
    const e = await repo.examRow(this.db, examId);
    if (!e || !e.revealedAt || e.seenAt) return;
    const now = this.now();
    await repo.markSeen(this.db, examId, now);
    if (this.trigger && e.topicId === (await this.activeTopicId())) {
      this.trigger = { ...this.trigger, studyMs: 0 };
      await this.saveTrigger(now);
    }
  }

  /** Only revealed exams are sent (examDetail is null before the reveal). */
  private async sendResults() {
    const detail = this.resultsExamId === null ? null : await repo.examDetail(this.db, this.resultsExamId);
    if (!detail) {
      await this.port.send({ view: 'empty', message: NO_RESULTS });
      return;
    }
    const history = await repo.revealedExams(this.db, detail.exam.topicId);
    await this.port.send({ view: 'results', payload: buildResults(detail, history, await bonusFor(this.db, detail.exam.id)) });
  }

  private async doExerciseAction(a: ExerciseAction): Promise<void> {
    const cur = this.current;
    this.current = null;
    let submitted = false;
    try {
      if (cur?.mode === 'cycle') {
        const now = this.now();
        if (a.kind === 'submit') {
          await repo.submitAnswer(this.db, cur.item, a.answer, now);
          submitted = true;
          this.notedAt = now.getTime();
        }
        else if (a.kind === 'later') await repo.laterItem(this.db, cur.item, now);
        else if (a.kind === 'skip') await repo.skipItem(this.db, cur.item);
        else await repo.releaseItem(this.db, cur.item);
      }
    } catch (e) {
      console.error(e);
      this.onError(SAVE_FAILED);
      // The exercise goes back to the cycle; nothing half-saved stays on screen.
      if (cur?.mode === 'cycle') await repo.releaseItem(this.db, cur.item).catch(console.error);
    } finally {
      // Written first, closed after: panel-closed can't race the write. Always closed: no dead panel.
      this.panelView = null;
      await this.port.closePanel();
    }
    if (submitted && cur?.mode === 'cycle') await this.maybeStartExam(cur.item.cycleId);
    if (a.kind === 'provider') await this.showPanel('provider');
    await this.emitStatus();
  }

  /** The last answer of a cycle starts its exam: graded and saved at once, revealed after the phase. */
  private async maybeStartExam(cycleId: number) {
    if (this.exam) return;
    try {
      await repo.dropExamsWithoutItems(this.db);
      const topicId = await repo.cycleTopicId(this.db, cycleId);
      if (!topicId || (await repo.answeredCycleWithoutExam(this.db, topicId)) !== cycleId) return;
      const row = await repo.createExam(this.db, cycleId, this.now(), { modelGrading: this.hasProvider });
      this.exam = { row, savedMs: 0, savedAt: this.now().getTime() };
      // The model request runs during the exam phase.
      if (row.status === 'grading') {
        await this.grader.kick(row.id);
        this.grader.poll();
      }
    } catch (e) {
      // The answers are saved: Help me study tries again.
      console.error(e);
      this.onError(EXAM_FAILED);
    }
  }

  private examDuration(row: repo.ExamRow): number {
    return examDurationMs(row.itemCount, isFastExam(this.settings));
  }

  /** The phase is over: progress saved, reveal steps run, the companion shows the result. */
  private async endExam() {
    const e = this.exam;
    if (!e) return;
    const now = this.now();
    await repo.saveExamMs(this.db, e.row.id, e.row.examMs);
    const row = await repo.examRow(this.db, e.row.id);
    if (row && row.status !== 'done') {
      // Grades not in yet: the exam waits; the reveal comes when they land (onLanded).
      await repo.setWaiting(this.db, row.id);
      this.exam = null;
      await this.refreshResult();
      return;
    }
    await repo.revealExam(this.db, e.row.id, now, this.rng, this.hasProvider);
    this.exam = null;
    // Grades may have landed during the phase: the fresh row has the final pass.
    this.reveal = { passed: row?.passed ?? e.row.passed, at: now.getTime() };
    await this.refreshResult();
  }

  /** The active topic's unseen result (the result bubble; holds asks back). */
  private async refreshResult() {
    const id = await this.activeTopicId();
    this.result = id ? await repo.unseenResult(this.db, id) : null;
  }

  /** One tick of the exam phase. True when what the page shows changed. */
  private async stepExamPhase(t: TickInput, gap: number, now: Date): Promise<boolean> {
    const e = this.exam;
    if (!e) return false;
    const dur = this.examDuration(e.row);
    const before = examPct(e.row.examMs, dur);
    e.row.examMs = stepExam(e.row.examMs, gap, t, this.menuOpen);
    if (e.row.examMs >= dur) {
      await this.endExam();
      return true;
    }
    if (e.row.examMs !== e.savedMs && now.getTime() - e.savedAt >= EXAM_SAVE_MS) {
      await repo.saveExamMs(this.db, e.row.id, e.row.examMs);
      e.savedMs = e.row.examMs;
      e.savedAt = now.getTime();
    }
    return examPct(e.row.examMs, dur) !== before;
  }

  private async doLibraryAction(a: LibraryAction): Promise<void> {
    this.libraryMessage = undefined;
    if (a.kind === 'open-folder') {
      try {
        await this.port.openTopicsFolder();
      } catch (e) {
        this.libraryMessage = String(e);
        await this.sendLibrary(false);
      }
      return;
    }
    if (a.kind === 'results') {
      const stored = (await repo.listTopics(this.db)).find((s) => s.source === a.source);
      const [latest] = stored ? await repo.revealedExams(this.db, stored.id) : [];
      if (latest) {
        await this.doOpenResults(latest.id);
        return;
      }
    }
    if (a.kind === 'provider') {
      await this.open('provider');
      return;
    }
    if (a.kind === 'import' || a.kind === 'create') {
      await this.open(a.kind);
      return;
    }
    if (a.kind === 'retry') {
      const stored = (await repo.listTopics(this.db)).find((s) => s.source === a.source);
      const waiting = stored ? (await repo.ungradedExams(this.db)).find((e) => e.topicId === stored.id) : undefined;
      if (waiting) {
        await this.grader.kick(waiting.id);
        this.grader.poll();
      }
    }
    if (a.kind === 'study') this.libraryMessage = (await this.study(a.source)) ?? undefined;
    if (a.kind === 'unload') await this.unload();
    if (a.kind === 'reset') this.libraryMessage = (await this.reset(a.source)) ?? undefined;
    if (a.kind === 'remove') await this.remove(a.source);
    await this.sendLibrary();
    await this.emitStatus();
  }

  private async leaveExercise() {
    if (this.current?.mode === 'cycle') await repo.releaseItem(this.db, this.current.item);
    this.current = null;
  }

  /** Closes the bubble and puts its item back where it came from (pending). */
  private async dropBubble() {
    await this.closeBubble('release');
  }

  /**
   * Closes the bubble and moves its item: queued (Later, timeout, DND), to the end (Skip), or back
   * (release). A failed write is reported and the item is put back, never left shown.
   */
  private async closeBubble(move: 'later' | 'skip' | 'release') {
    const b = this.bubble;
    if (!b) return;
    this.bubble = null;
    try {
      if (move === 'later') await repo.laterItem(this.db, b.item, this.now());
      else if (move === 'skip') await repo.skipItem(this.db, b.item);
      else await repo.releaseItem(this.db, b.item);
    } catch (e) {
      console.error(e);
      this.onError(SAVE_FAILED);
      await repo.releaseItem(this.db, b.item).catch(console.error);
    }
  }

  /** Makes the topic active. Returns why it can't when it's refused (shown at the top of the library). */
  private async study(source: string): Promise<string | null> {
    if (this.exam) return "Can't switch topics during an exam. Try again when it's over."; // no switching while the exam runs
    // A file saved by the Import view since the last scan.
    if (!source.startsWith('builtin:') && !this.candidates.has(source)) await this.scanFiles();
    const stored = (await repo.listTopics(this.db)).find((s) => s.source === source) ?? null;
    const cand = this.candidates.get(source) ?? (await this.builtinCandidates()).find((c) => c.source === source) ?? null;
    // The file's topic when it validates; else the saved snapshot (file removed or now broken).
    const topic = cand?.validation.topic ?? (stored ? decodeTopic(stored.json) : null);
    if (!topic) return "Can't read this topic: its file is gone and the saved copy is damaged.";
    // A locked series part (also from Import's "Study part 1" or a reset): the library's rule decides.
    const refusal = studyRefusal(await this.libraryEntries(false), source);
    if (refusal) return refusal;
    if (playable(topic, this.hasProvider).length === 0) return `“${topic.meta.title}” has only open exercises: connect a provider to study it.`;
    const hash = (cand?.validation.topic ? cand.hash : stored?.fileHash) ?? '';
    const before = await this.activeTopicId();
    const id = await repo.studyTopic(this.db, { source, hash, topic }, this.now(), this.rng, this.hasProvider);
    // The passed/failed moment belongs to the topic it happened in.
    if (id !== before) this.reveal = null;
    // The bubble only serves the active topic.
    if (this.bubble && this.bubble.topicId !== id) await this.dropBubble();
    this.onTopicStarted(source);
    return null;
  }

  /** No active topic: the companion idles and asks nothing. The topic's round stays as it is. */
  private async unload() {
    if (this.exam) return;
    await this.dropBubble();
    await this.leaveExercise();
    this.reveal = null;
    await repo.setActiveTopicId(this.db, null);
  }

  /**
   * A clean start: the round in progress is deleted (exams kept); the active topic gets a new one.
   * When it can't (open-only and no provider), the topic is unloaded and the refusal returned.
   */
  private async reset(source: string): Promise<string | null> {
    if (this.exam) return null;
    const stored = (await repo.listTopics(this.db)).find((s) => s.source === source);
    if (!stored) return null;
    // Their items are about to be deleted: forget them, nothing to put back.
    if (this.bubble?.topicId === stored.id) this.bubble = null;
    if (this.current?.mode === 'cycle' && (await repo.cycleTopicId(this.db, this.current.item.cycleId)) === stored.id) this.current = null;
    await repo.resetTopic(this.db, stored.id);
    if ((await this.activeTopicId()) !== stored.id) return null;
    this.reveal = null;
    const refusal = await this.study(source);
    if (refusal) await this.unload();
    return refusal;
  }

  /** Removes a "File removed" topic and its progress. Refused during an exam or while its file is in the folder. */
  private async remove(source: string) {
    if (this.exam || source.startsWith('builtin:')) return;
    const stored = (await repo.listTopics(this.db)).find((s) => s.source === source);
    if (!stored) return;
    await this.scanFiles();
    if (this.candidates.has(source)) return;
    // Its items are about to be deleted: forget them, nothing to put back.
    if (this.bubble?.topicId === stored.id) this.bubble = null;
    if (this.current?.mode === 'cycle' && (await repo.cycleTopicId(this.db, this.current.item.cycleId)) === stored.id) this.current = null;
    if ((await this.activeTopicId()) === stored.id) this.reveal = null;
    await repo.removeTopic(this.db, stored.id);
  }

  private async doTick(t: TickInput): Promise<void> {
    if (!this.trigger) return; // not started yet
    const now = this.now();
    const gap = tickGapMs(this.prev, now);
    let changed = false;

    // Bubble timeout: only while it can be seen.
    if (this.bubble && !t.hidden && !t.steppedBack && !this.menuOpen) {
      this.bubble.seenMs += gap;
      if (this.bubble.seenMs >= BUBBLE_TIMEOUT_MS) {
        await this.closeBubble('later');
        changed = true;
      }
    }

    const examChanged = await this.stepExamPhase(t, gap, now);

    const before = this.trigger;
    const cfg = { intervalMs: intervalMs(this.settings, this.dev), pushesPerDay: this.settings.pushesPerDay };
    // The exam and an unseen result count as a bubble: no asks and no study time meanwhile.
    const base = { bubbleUp: this.bubble !== null || this.result !== null || this.exam !== null || this.waitingActive || this.intro, exerciseOpen: this.panelView === 'exercise', panelOpen: this.panelView !== null };
    // Most ticks can't ask: decide that without the DB. The queue count comes from memory (refreshed
    // on every status change); pending items can only hold an ask back, so they're checked on an ask.
    let r = step(before, this.prev, now, t, { ...base, queuedCount: this.queued, hasPending: true }, cfg);
    let active: { id: string; topic: Topic } | null = null;
    if (r.ask) {
      active = await this.activeTopic();
      if (active) await repo.repairEmptyCycle(this.db, active.id, now, this.rng, this.hasProvider);
      r = step(before, this.prev, now, t, {
        ...base,
        queuedCount: active ? await repo.queuedCount(this.db, active.id) : 0,
        hasPending: active ? (await repo.nextPending(this.db, active.id)) !== null : false,
      }, cfg);
    }
    this.trigger = r.state;
    this.prev = { at: now, idleMs: t.idleMs };
    this.onStudyTime({ studyMs: r.state.studyMs, intervalMs: cfg.intervalMs });
    if (before.dndUntil !== r.state.dndUntil) changed = true;

    if (r.ask && active) {
      const item = await repo.nextPending(this.db, active.id);
      if (item) {
        await repo.markShown(this.db, item);
        this.bubble = { topicId: active.id, item, lessonTitle: lessonTitleOf(active.topic, item.exerciseId), seenMs: 0 };
        changed = true;
        if (this.settings.soundCue) await this.port.playChime().catch(console.error);
      }
    }

    const due = now.getTime() - this.lastSave >= TRIGGER_SAVE_MS && JSON.stringify(r.state) !== this.lastSaved;
    if (r.ask || changed || due || before.pushDate !== r.state.pushDate) await this.saveTrigger(now);
    // Dozing: only from studying or idle; anything that takes over wakes it.
    const nowMs = now.getTime();
    const busy = this.bubble !== null || this.result !== null || this.exam !== null || this.waitingActive || this.panelView !== null || this.intro;
    const recent = (at: number | null | undefined, ms: number) => at != null && nowMs - at < ms;
    const canSleep = !busy && !recent(this.reveal?.at, RESULT_STATE_MS) && !recent(this.notedAt, NOTED_MS);
    if (this.doze.tick({ nowMs, idleMs: t.idleMs, canSleep, mustWake: busy })) changed = true;
    const drowsy = this.hasCycle && canSleep && !this.doze.dozing && t.idleMs >= ACTIVE_WINDOW_MS;
    if (drowsy !== this.drowsy) {
      this.drowsy = drowsy;
      changed = true;
    }

    if (changed || examChanged) await this.emitStatus();
    this.grader.poll();
  }

  private async saveTrigger(now: Date) {
    if (!this.trigger) return;
    await repo.saveTrigger(this.db, this.trigger);
    this.lastSave = now.getTime();
    this.lastSaved = JSON.stringify(this.trigger);
  }

  private async doBubbleAction(kind: 'help' | 'later' | 'skip'): Promise<void> {
    const b = this.bubble;
    if (!b) return;
    if (kind === 'help') {
      const topic = await repo.getTopic(this.db, b.topicId);
      if (topic) {
        this.bubble = null;
        await this.emitStatus();
        await this.showItem(topic, b.item);
        return;
      }
      await this.closeBubble('release');
    } else {
      await this.closeBubble(kind);
    }
    await this.emitStatus();
  }

  private async doOpenQueue(): Promise<void> {
    await this.dropBubble();
    const active = await this.activeTopic();
    const item = active ? await repo.oldestQueued(this.db, active.id) : null;
    if (active && item && !(this.current?.mode === 'cycle' && this.current.item.exerciseId === item.exerciseId && this.current.item.cycleId === item.cycleId)) {
      await this.leaveExercise();
      await this.showItem(active.topic, item);
    }
    await this.emitStatus();
  }

  private async doSetDnd(kind: 'hour' | 'tomorrow' | 'off'): Promise<void> {
    await this.wakeForUse();
    if (!this.trigger) return;
    const now = this.now();
    this.trigger = { ...this.trigger, dndUntil: kind === 'off' ? null : dndUntil(kind, now) };
    // Quiet means quiet: a waiting bubble goes to the queue.
    if (kind !== 'off') await this.closeBubble('later');
    await this.saveTrigger(now);
    await this.emitStatus();
  }

  private async emitStatus() {
    const id = await this.activeTopicId();
    await this.refreshResult();
    const counts = id ? await repo.cycleCounts(this.db, id) : null;
    const e = this.exam;
    const r = this.result;
    const waiting = await this.visibleExams(await repo.waitingExams(this.db));
    const mine = id ? (waiting.find((w) => w.topicId === id) ?? null) : null;
    const s: CompanionStatus = {
      bubble: this.bubble ? { lessonTitle: this.bubble.lessonTitle } : null,
      queued: id ? await repo.queuedCount(this.db, id) : 0,
      // The exam bar replaces the progress bar while the exam runs.
      progress: e ? null : counts,
      dndUntil: this.trigger?.dndUntil ?? null,
      exam: e ? { pct: examPct(e.row.examMs, this.examDuration(e.row)) } : null,
      result: r ? { examId: r.id, passed: r.passed, score: r.score, points: r.points, bonus: await bonusFor(this.db, r.id), unlocked: await unlockedBy(this.db, r.id) } : null,
      waiting: mine ? this.waitingInfo(mine) : null,
      waitingOthers: waiting.filter((w) => w !== mine).length,
      wardrobeNew: await shop.hasNewUnlocks(this.db, await shop.getSeenAt(this.db)),
      state: {
        examRunning: e !== null,
        reveal: this.reveal,
        bubbleUp: this.bubble !== null,
        notedAt: this.notedAt,
        studying: counts !== null,
        dozing: this.doze.dozing,
        drowsy: this.drowsy,
        waiting: mine !== null,
      },
    };
    this.waitingActive = mine !== null;
    this.queued = s.queued;
    this.hasCycle = s.state.studying;
    this.onStatus(s);
    const text = trayTooltip(s, this.now());
    if (text !== this.lastTray) {
      this.lastTray = text;
      await this.port.setTrayStatus(text).catch(console.error);
    }
  }

  private waitingInfo(e: repo.ExamRow): WaitingInfo {
    return {
      examId: e.id,
      error: e.lastError,
      nextRetryAt: e.nextRetryAt ? Date.parse(e.nextRetryAt) : null,
      inFlight: this.grader.inFlight === e.id,
    };
  }

  private async builtinCandidates(): Promise<Candidate[]> {
    this.builtins ??= await Promise.all(this.samples.map((s) => toCandidate(`builtin:${s.name}`, { text: s.text }, { minPerCycle: s.minPerCycle })));
    return this.builtins;
  }

  /** Reads the topics folder again into `candidates` (built-ins included). */
  private async scanFiles() {
    const builtins = await this.builtinCandidates();
    let files: Candidate[];
    try {
      const listed = await this.port.listTopicFiles();
      files = await Promise.all(listed.map((f) => toCandidate(f.name, f)));
      this.scanError = undefined;
    } catch (e) {
      this.scanError = `Can't read the topics folder: ${e}`;
      files = [];
    }
    this.candidates = new Map([...builtins, ...files].map((c) => [c.source, c]));
  }

  /** Rebuilds the rows. Rescans the folder unless `rescan` is false (reuses the last scan). */
  private async sendLibrary(rescan = true) {
    const entries = await this.libraryEntries(rescan);
    const d = await getDraft(this.db).catch(() => null);
    const draft = d?.kind === 'series' ? { have: Object.keys(d.parts).length, of: d.of } : null;
    // An action's message is shown once; it doesn't come back when Topics opens again.
    const message = this.libraryMessage ?? this.scanError;
    this.libraryMessage = undefined;
    await this.port.send({ view: 'library', entries, draft, message });
  }

  /** The library as entries (series grouped, locks worked out). Rescans the folder unless `rescan` is false. */
  private async libraryEntries(rescan: boolean): Promise<LibraryEntry[]> {
    if (rescan) await this.scanFiles();
    const builtins = await this.builtinCandidates();
    const files = [...this.candidates.values()].filter((c) => !c.source.startsWith('builtin:'));
    const hidden = await this.hiddenIds();
    const stored = (await repo.listTopics(this.db)).filter((s) => !hidden.has(s.id));
    const exams: ExamSummary = new Map();
    const openCycles = new Set<string>();
    const waiting = new Map<string, WaitingInfo>();
    for (const w of await this.visibleExams(await repo.waitingExams(this.db))) waiting.set(w.topicId, this.waitingInfo(w));
    for (const s of stored) {
      const any = (await repo.revealedExams(this.db, s.id)).length > 0;
      if (any) exams.set(s.id, { any, unseen: (await repo.unseenResult(this.db, s.id)) !== null });
      if ((await repo.openCycleId(this.db, s.id)) !== null) openCycles.add(s.id);
    }
    return buildLibrary({
      builtins,
      files,
      stored,
      activeTopicId: await this.activeTopicId(),
      exams,
      examRunning: this.exam !== null,
      openCycles,
      hasProvider: this.hasProvider,
      waiting,
      nowMs: this.now().getTime(),
      passed: await repo.passedTopicIds(this.db),
    });
  }
}
