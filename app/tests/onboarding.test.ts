import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import { Onboarding, type IntroStatus, type OnboardingDeps } from '../src/lib/study/onboarding';
import type { PanelData, PanelView, WelcomePayload } from '../src/lib/panel/protocol';
import { saveSetting } from '../src/lib/settings';

class Fake {
  intro: boolean[] = [];
  started: string[] = [];
  asked = 0;
  refuse: string | null = null;
  opened: { view: PanelView; back?: 'welcome' }[] = [];
  closed = 0;
  sent: PanelData[] = [];
  provider = false;
  interval = 15;
  /** saveUpdates calls, each with the topics started so far. */
  updates: { weekly: boolean; started: number }[] = [];
  statuses: IntroStatus[] = [];
  /** Set by the test: the module under test, so startTopic can call back like the controller. */
  ob: Onboarding | null = null;
  deps(): OnboardingDeps {
    return {
      controller: {
        setIntro: (on) => void this.intro.push(on),
        startTopic: async (source) => {
          if (this.refuse) return this.refuse;
          this.started.push(source);
          // The controller tells the page a topic started (without waiting).
          void this.ob?.onTopicStarted(source);
          return null;
        },
        askNow: async () => {
          this.asked++;
          return true;
        },
      },
      openPanel: async (view, back) => void this.opened.push(back ? { view, back } : { view }),
      closePanel: async () => void this.closed++,
      send: async (d) => void this.sent.push(d),
      hasProvider: () => this.provider,
      askIntervalMin: () => this.interval,
      saveAskInterval: async (m) => void (this.interval = m),
      updates: () => ({ supported: true, weekly: true }),
      saveUpdates: async (weekly) => void this.updates.push({ weekly, started: this.started.length }),
      onStatus: (s) => void this.statuses.push(s),
    };
  }
  payload(): WelcomePayload {
    const d = this.sent.at(-1)!;
    if (d.view !== 'welcome') throw new Error(`not welcome: ${d.view}`);
    return d.payload;
  }
}

let db: Db;
let f: Fake;
let ob: Onboarding;

async function make() {
  f.ob = ob = new Onboarding(db, f.deps());
  await ob.start();
}
const onboardedRow = async () => (await db.select<{ value: string }>("select value from settings where key = 'onboarded'"))[0]?.value ?? null;
/** Bubbles 1–4, then Pick a topic, then the panel reports ready. */
async function toWelcome() {
  for (let i = 0; i < 4; i++) await ob.bubbleNext();
  await ob.onPanelReady();
}

beforeEach(async () => {
  db = openTestDb();
  f = new Fake();
  await make();
});

describe('Onboarding: who sees it', () => {
  test('fresh DB starts at bubble 1 with the intro hold on', () => {
    expect(ob.status()).toEqual({ bubble: 1 });
    expect(f.intro).toEqual([true]);
  });

  test('existing DB with a topic row is auto-onboarded and never shows a bubble', async () => {
    db = openTestDb();
    f = new Fake();
    await db.execute("insert into topics (id, title, source, json, imported_at) values ('t', 'T', 's', '{}', 'x')");
    await make();
    expect(ob.status()).toBeNull();
    expect(f.intro).toEqual([]);
    expect(await onboardedRow()).toBe('true');
  });

  test('existing DB with only a wallet row is auto-onboarded too', async () => {
    db = openTestDb();
    f = new Fake();
    await db.execute("insert into wallet (delta, reason, at) values (100, 'dev', 'x')");
    await make();
    expect(ob.status()).toBeNull();
  });

  test('a stored false is never auto-set (dev replay)', async () => {
    await db.execute("insert into topics (id, title, source, json, imported_at) values ('t', 'T', 's', '{}', 'x')");
    await saveSetting(db, 'onboarded', false);
    await make();
    expect(ob.status()).toEqual({ bubble: 1 });
  });

  test('quit mid-flow: a new Onboarding on the same DB starts at bubble 1', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:spanish-basics' });
    await ob.onAction({ kind: 'next' });
    f = new Fake();
    await make();
    expect(ob.status()).toEqual({ bubble: 1 });
    expect(await onboardedRow()).toBeNull();
  });
});

describe('Onboarding: bubbles and Welcome', () => {
  test('bubbles 1→4, then Pick a topic opens the Welcome panel and hides the bubble', async () => {
    await ob.bubbleNext();
    expect(ob.status()).toEqual({ bubble: 2 });
    await ob.bubbleNext();
    await ob.bubbleNext();
    expect(ob.status()).toEqual({ bubble: 4 });
    expect(f.opened).toEqual([]);
    await ob.bubbleNext();
    expect(f.opened).toEqual([{ view: 'welcome' }]);
    expect(ob.status()).toBeNull();
    expect(f.statuses.at(-1)).toBeNull();
  });

  test('Pick a topic: the panel fails to open, so bubble 4 comes back', async () => {
    for (let i = 0; i < 3; i++) await ob.bubbleNext();
    const deps = f.deps();
    f.ob = ob = new Onboarding(db, { ...deps, openPanel: async () => Promise.reject(new Error('panel still closing')) });
    await ob.start();
    for (let i = 0; i < 3; i++) await ob.bubbleNext();
    await expect(ob.bubbleNext()).rejects.toThrow('panel still closing');
    expect(ob.status()).toEqual({ bubble: 4 });
    expect(f.statuses.at(-1)).toEqual({ bubble: 4 });
  });

  test('step 1 lists the samples, solar as one series card, nothing selected', async () => {
    await toWelcome();
    const p = f.payload();
    expect(p.step).toBe(1);
    expect(p.selected).toBeNull();
    expect(p.cards.map((c) => c.source)).toEqual(['builtin:general-knowledge', 'builtin:spanish-basics', 'builtin:chinese-conversation', 'builtin:solar-system-1']);
    const solar = p.cards[3];
    expect(solar).toMatchObject({ title: 'The Solar System', series: true, note: 'Series · 3 parts · each part opens when the one before is passed' });
    expect(p.cards[0].note).toBe('Beginner · works offline');
  });

  test('the Chinese card note depends on the provider', async () => {
    await toWelcome();
    expect(f.payload().cards[2].note).toBe('B1 · 2 answers need AI grading; without it, plays the other 18');
    f.provider = true;
    await ob.onPanelReady();
    expect(f.payload().cards[2].note).toBe('B1');
  });

  test('next is refused on step 1 until a card is selected', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'next' });
    expect(f.payload().step).toBe(1);
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'next' });
    expect(f.payload()).toMatchObject({ step: 2, selected: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'back' });
    expect(f.payload().step).toBe(1);
  });

  test('a source that is not a card is not selected', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:solar-system-2' });
    expect(f.payload().selected).toBeNull();
  });

  test('start saves the interval, sets onboarded, starts the topic, closes the panel, asks now', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'next' });
    await ob.onAction({ kind: 'next' });
    expect(f.payload()).toMatchObject({ step: 3, askIntervalMin: 15 });
    await ob.onAction({ kind: 'start', askIntervalMin: 20, weeklyUpdates: true });
    expect(f.interval).toBe(20);
    expect(await onboardedRow()).toBe('true');
    expect(f.started).toEqual(['builtin:general-knowledge']);
    expect(f.closed).toBe(1);
    expect(f.asked).toBe(1);
    expect(f.intro).toEqual([true, false]);
    expect(ob.status()).toBeNull();
  });

  test('start saves the updates choice before the topic starts', async () => {
    await toWelcome();
    expect(f.payload().updates).toEqual({ supported: true, weekly: true });
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'start', askIntervalMin: 15, weeklyUpdates: false });
    expect(f.updates).toEqual([{ weekly: false, started: 0 }]);
  });

  test('running until the end, also while the panel shows Welcome', async () => {
    await toWelcome();
    expect(ob.status()).toBeNull();
    expect(ob.running).toBe(true);
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'start', askIntervalMin: 15, weeklyUpdates: true });
    expect(ob.running).toBe(false);
  });

  test('a topic started from the library instead never saw the updates tick', async () => {
    await toWelcome();
    await ob.onTopicStarted('builtin:spanish-basics');
    expect(ob.running).toBe(false);
    expect(f.updates).toEqual([]);
  });

  test('a refused start stays on step 1 with the message', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    f.refuse = 'Nope.';
    await ob.onAction({ kind: 'start', askIntervalMin: 15, weeklyUpdates: true });
    expect(f.payload()).toMatchObject({ step: 1, message: 'Nope.' });
    expect(await onboardedRow()).toBeNull();
    expect(f.asked).toBe(0);
  });

  test('panel closed mid-flow shows bubble 4; Pick a topic goes back to the same step', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'next' });
    await ob.onPanelClosed();
    expect(ob.status()).toEqual({ bubble: 4 });
    await ob.bubbleNext();
    await ob.onPanelReady();
    expect(f.payload()).toMatchObject({ step: 2, selected: 'builtin:general-knowledge' });
  });
});

describe('Onboarding: detours', () => {
  test('provider detour opens Provider with back, returns to step 3 when a provider was saved', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'next' });
    await ob.onAction({ kind: 'provider' });
    expect(f.opened.at(-1)).toEqual({ view: 'provider', back: 'welcome' });
    expect(ob.status()).toBeNull();
    f.provider = true;
    await ob.onPanelReady();
    expect(f.payload()).toMatchObject({ step: 3, hasProvider: true });
  });

  test('provider detour without a save returns to step 2', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'select', source: 'builtin:general-knowledge' });
    await ob.onAction({ kind: 'next' });
    await ob.onAction({ kind: 'provider' });
    await ob.onPanelReady();
    expect(f.payload().step).toBe(2);
  });

  test('create and import detours open their views with back', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'create' });
    expect(f.opened.at(-1)).toEqual({ view: 'create', back: 'welcome' });
    await ob.onPanelReady();
    expect(f.payload().step).toBe(1);
    await ob.onAction({ kind: 'import' });
    expect(f.opened.at(-1)).toEqual({ view: 'import', back: 'welcome' });
  });

  test('a topic saved in a detour is listed first, selected, and Welcome goes to step 2', async () => {
    await toWelcome();
    await ob.onAction({ kind: 'import' });
    await ob.onAction({ kind: 'saved', source: 'My topic.json', title: 'My topic' });
    expect(f.opened.at(-1)).toEqual({ view: 'welcome' });
    await ob.onPanelReady();
    const p = f.payload();
    expect(p).toMatchObject({ step: 2, selected: 'My topic.json' });
    expect(p.cards[0]).toMatchObject({ source: 'My topic.json', title: 'My topic', series: false });
  });

  test('library study during the intro finishes the flow', async () => {
    await ob.bubbleNext();
    await ob.onTopicStarted('builtin:spanish-basics');
    expect(await onboardedRow()).toBe('true');
    expect(f.intro).toEqual([true, false]);
    expect(f.asked).toBe(1);
    expect(f.closed).toBe(0);
    expect(ob.status()).toBeNull();
  });

  test('once onboarded, topic starts change nothing', async () => {
    await ob.onTopicStarted('builtin:spanish-basics');
    await ob.onTopicStarted('builtin:general-knowledge');
    expect(f.asked).toBe(1);
  });

  test('dev replay starts the intro again', async () => {
    await ob.onTopicStarted('builtin:spanish-basics');
    await ob.replay();
    expect(ob.status()).toEqual({ bubble: 1 });
    expect(await onboardedRow()).toBe('false');
    expect(f.intro.at(-1)).toBe(true);
  });
});
