// The first-launch flow: four intro bubbles from Moyu, then the Welcome view in the panel (topic,
// optional AI grading, preferences), then the first question at once. Shown once per profile:
// `onboarded` is stored at the end, and set silently on databases that already hold data.
import type { Db } from '../db/db';
import type { PanelData, PanelView, WelcomeAction, WelcomeCard, WelcomePayload } from '../panel/protocol';
import { saveSetting } from '../settings';
import { SAMPLES } from '../topics/samples';
import { seriesTitle } from '../topics/series';
import type { Topic } from '../topics/schema';
import type { StudyController } from './controller';

/** The intro bubble on screen (1–4), or null (flow over, or the panel shows it). */
export type IntroStatus = { bubble: 1 | 2 | 3 | 4 } | null;

export type OnboardingDeps = {
  controller: Pick<StudyController, 'setIntro' | 'startTopic' | 'askNow'>;
  /** back: the view offers a way back to Welcome. */
  openPanel(view: PanelView, back?: 'welcome'): Promise<void>;
  closePanel(): Promise<void>;
  send(data: PanelData): Promise<void>;
  hasProvider(): boolean;
  askIntervalMin(): number;
  saveAskInterval(min: number): Promise<void>;
  updates(): { supported: boolean; weekly: boolean };
  /** The updates tick was seen and confirmed with Start studying. */
  saveUpdates(weekly: boolean): Promise<void>;
  onStatus(s: IntroStatus): void;
};

type Detour = 'provider' | 'create' | 'import';

/** Whether this database already holds anything a user did (topics, rounds, exams, points). */
async function hasData(db: Db): Promise<boolean> {
  const [r] = await db.select<{ n: number }>(
    `select (exists (select 1 from topics) or exists (select 1 from cycles) or exists (select 1 from exams)
       or exists (select 1 from wallet)) as n`,
  );
  return Number(r.n) === 1;
}

/** The sample cards: single topics, then each built-in series as one card (its part 1). */
function sampleCards(hasProvider: boolean): WelcomeCard[] {
  const cards: WelcomeCard[] = [];
  const series = new Map<string, { titles: string[]; card: WelcomeCard }>();
  for (const s of SAMPLES) {
    const t = JSON.parse(s.text) as Topic;
    const source = `builtin:${s.name}`;
    const sr = t.series;
    if (sr?.id) {
      const g = series.get(sr.id);
      if (g) {
        g.titles.push(t.meta.title);
        continue;
      }
      const card = { source, title: t.meta.title, note: '', series: true };
      series.set(sr.id, { titles: [t.meta.title], card });
      cards.push(card);
      continue;
    }
    const open = t.exercises.filter((e) => e.type === 'open').length;
    const extra =
      open === 0 ? 'works offline'
      : hasProvider ? null
      : `${open} answers need AI grading; without it, plays the other ${t.exercises.length - open}`;
    const note = [t.meta.level, extra].filter(Boolean).join(' · ');
    cards.push({ source, title: t.meta.title, note, series: false });
  }
  for (const { titles, card } of series.values()) {
    card.title = seriesTitle(titles);
    card.note = `Series · ${titles.length} parts · each part opens when the one before is passed`;
  }
  return cards;
}

export class Onboarding {
  private onboarded = true;
  private bubble: 1 | 2 | 3 | 4 = 1;
  /** The panel shows Welcome or one of its detours: the bubble is hidden. */
  private inPanel = false;
  private step: 1 | 2 | 3 = 1;
  private selected: string | null = null;
  private saved: WelcomeCard | null = null;
  private detour: Detour | null = null;
  private message: string | undefined;
  /** Start studying is running: its own topic start doesn't finish the flow a second time. */
  private finishing = false;

  constructor(
    private db: Db,
    private deps: OnboardingDeps,
  ) {}

  async start(): Promise<void> {
    const [row] = await this.db.select<{ value: string }>("select value from settings where key = 'onboarded'");
    if (!row && (await hasData(this.db))) await saveSetting(this.db, 'onboarded', true);
    this.onboarded = row ? row.value === 'true' : await hasData(this.db);
    if (!this.onboarded) this.begin();
  }

  status(): IntroStatus {
    return this.onboarded || this.inPanel ? null : { bubble: this.bubble };
  }

  /** The flow isn't over yet, also while the panel shows Welcome (status() is null then). */
  get running(): boolean {
    return !this.onboarded;
  }

  /** The intro bubble's button: the next bubble, or (on the last) the Welcome view. */
  async bubbleNext(): Promise<void> {
    if (this.onboarded) return;
    if (this.bubble < 4) {
      this.bubble = (this.bubble + 1) as 2 | 3 | 4;
      this.emit();
      return;
    }
    this.inPanel = true;
    this.emit();
    try {
      await this.deps.openPanel('welcome');
    } catch (e) {
      // No panel: bring bubble 4 back so the user can try again.
      this.inPanel = false;
      this.emit();
      throw e;
    }
  }

  /** The Welcome view loaded (first time, or back from a detour). */
  async onPanelReady(): Promise<void> {
    if (this.onboarded) return;
    if (this.detour === 'provider') this.step = this.deps.hasProvider() ? 3 : 2;
    else if (this.detour) this.step = 1;
    this.detour = null;
    this.inPanel = true;
    this.emit();
    await this.sendWelcome();
  }

  async onAction(a: WelcomeAction): Promise<void> {
    if (this.onboarded) return;
    this.message = undefined;
    switch (a.kind) {
      case 'select':
        if (this.cards().some((c) => c.source === a.source)) this.selected = a.source;
        break;
      case 'next':
        if (this.step === 1 && !this.selected) break;
        if (this.step < 3) this.step = (this.step + 1) as 2 | 3;
        break;
      case 'back':
        if (this.step > 1) this.step = (this.step - 1) as 1 | 2;
        break;
      case 'create':
      case 'import':
      case 'provider':
        this.detour = a.kind;
        await this.deps.openPanel(a.kind, 'welcome');
        return;
      case 'saved':
        this.saved = { source: a.source, title: a.title, note: 'Your topic', series: false };
        this.selected = a.source;
        this.step = 2;
        this.detour = null;
        await this.deps.openPanel('welcome');
        return;
      case 'start':
        await this.deps.saveAskInterval(a.askIntervalMin);
        await this.deps.saveUpdates(a.weeklyUpdates);
        await this.startStudying();
        return;
    }
    await this.sendWelcome();
  }

  /** The panel window closed before the flow ended: Moyu asks again (bubble 4). */
  async onPanelClosed(): Promise<void> {
    if (this.onboarded || !this.inPanel) return;
    this.inPanel = false;
    this.detour = null;
    this.bubble = 4;
    this.emit();
  }

  /** Any topic start (library, Import's Study, Start studying) during the intro ends it. */
  async onTopicStarted(_source: string): Promise<void> {
    if (this.onboarded || this.finishing) return;
    await this.finish(false);
  }

  /** Dev builds: show the first launch again (a stored false is never auto-set). */
  async replay(): Promise<void> {
    await saveSetting(this.db, 'onboarded', false);
    this.onboarded = false;
    this.step = 1;
    this.selected = null;
    this.saved = null;
    this.detour = null;
    this.message = undefined;
    this.begin();
  }

  private begin() {
    this.bubble = 1;
    this.inPanel = false;
    this.deps.controller.setIntro(true);
    this.emit();
  }

  private async startStudying() {
    if (!this.selected) return;
    this.finishing = true;
    try {
      const refusal = await this.deps.controller.startTopic(this.selected);
      if (refusal) {
        this.step = 1;
        this.message = refusal;
        await this.sendWelcome();
        return;
      }
      await this.finish(true);
    } finally {
      this.finishing = false;
    }
  }

  /** closePanel: the panel shows Welcome (a Library study leaves its panel as it is). */
  private async finish(closePanel: boolean) {
    await saveSetting(this.db, 'onboarded', true);
    this.onboarded = true;
    this.inPanel = false;
    this.deps.controller.setIntro(false);
    this.emit();
    if (closePanel) await this.deps.closePanel();
    await this.deps.controller.askNow();
  }

  private cards(): WelcomeCard[] {
    const samples = sampleCards(this.deps.hasProvider());
    return this.saved ? [this.saved, ...samples.filter((c) => c.source !== this.saved!.source)] : samples;
  }

  private sendWelcome(): Promise<void> {
    const payload: WelcomePayload = {
      step: this.step,
      cards: this.cards(),
      selected: this.selected,
      hasProvider: this.deps.hasProvider(),
      askIntervalMin: this.deps.askIntervalMin(),
      updates: this.deps.updates(),
      ...(this.message ? { message: this.message } : {}),
    };
    return this.deps.send({ view: 'welcome', payload });
  }

  private emit() {
    this.deps.onStatus(this.status());
  }
}
