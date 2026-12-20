import { expect, test } from 'vitest';
import { AnimDirector, baseTag, isTwin } from '../src/lib/companion/animation';
import { BOOP_LOOK_MS, CLASSIC_MOMENTS, GOOFY_MAX_MS, GOOFY_MIN_MS, GOOFY_MS, LOOK_UP_MS, MOMENT_ITEM_CHANCE, MOMENT_MAX_MS, MOMENT_MIN_MS } from '../src/lib/config';

/** rng 0.25: wait 22.5 s, page turn. rng 0.75: wait 37.5 s, look-up. */
const r = () => 0.25;
const r75 = () => 0.75;

test('constants from the design', () => {
  expect([MOMENT_MIN_MS, MOMENT_MAX_MS, LOOK_UP_MS]).toEqual([15_000, 45_000, 3_000]);
});

test('base tag per state', () => {
  expect(['idle', 'studying', 'asking', 'noted', 'exam', 'passed', 'failed'].map((s) => baseTag(s as never))).toEqual([
    'idle', 'studying', 'raise_hand_hold', 'noted', 'exam', 'passed_in', 'failed',
  ]);
});

test('first state plays its base tag; same state again plays nothing', () => {
  const d = new AnimDirector(r);
  expect(d.setState('studying', 0)).toBe('studying');
  expect(d.setState('studying', 1)).toBeNull();
});

test('starting in asking raises the hand', () => expect(new AnimDirector(r).setState('asking', 0)).toBe('raise_hand_in'));

test('asking goes through hand in / out, then the current state', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.setState('asking', 1)).toBe('raise_hand_in');
  expect(d.setState('studying', 2)).toBe('raise_hand_out');
  expect(d.setState('noted', 3)).toBeNull(); // the hand is still coming down
  expect(d.onEnd('raise_hand_out', 4)).toBe('noted');
});

test('asking again while the hand comes down raises it again', () => {
  const d = new AnimDirector(r);
  d.setState('asking', 0);
  expect(d.setState('studying', 1)).toBe('raise_hand_out');
  expect(d.setState('asking', 2)).toBe('raise_hand_in');
});

test('noted and failed hold', () => {
  const d = new AnimDirector(r);
  d.setState('failed', 0);
  expect(d.onEnd('failed', 1)).toBeNull();
  d.setState('noted', 2);
  expect(d.onEnd('noted', 3)).toBeNull();
});

test('a moment after the wait; the page turn ends back into studying', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.tick(22_499)).toBeNull();
  expect(d.tick(22_500)).toBe('study_page');
  expect(d.tick(40_000)).toBeNull(); // no second moment while one runs
  expect(d.onEnd('study_page', 23_200)).toBe('studying');
  expect(d.tick(23_201)).toBeNull(); // fresh wait
  expect(d.tick(45_700)).toBe('study_page');
});

test('look-up plays idle for LOOK_UP_MS', () => {
  const d = new AnimDirector(r75);
  d.setState('studying', 0);
  expect(d.tick(50_000)).toBe('idle');
  expect(d.tick(52_999)).toBeNull();
  expect(d.tick(53_000)).toBe('studying');
  expect(d.tick(53_001)).toBeNull();
});

test('no moments outside studying; a fresh wait after coming back', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  d.setState('exam', 1_000);
  expect(d.tick(100_000)).toBeNull();
  d.setState('studying', 200_000);
  expect(d.tick(200_001)).toBeNull();
  expect(d.tick(230_000)).toBe('study_page');
});

test('a state change ends a look-up moment', () => {
  const d = new AnimDirector(r75);
  d.setState('studying', 0);
  d.tick(50_000);
  expect(d.setState('asking', 50_100)).toBe('raise_hand_in');
  expect(d.tick(60_000)).toBeNull();
});

test('back from asking into studying: fresh wait, no instant moment', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  d.setState('asking', 100_000);
  d.setState('studying', 101_000);
  expect(d.onEnd('raise_hand_out', 101_200)).toBe('studying');
  expect(d.tick(101_300)).toBeNull();
  expect(d.tick(131_000)).toBe('study_page');
});

test('preview: one-shot returns to the state tag; looping preview ends on a state change', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.preview('failed', 1)).toBe('failed');
  expect(d.onEnd('failed', 2)).toBe('studying');
  expect(d.preview('exam', 3)).toBe('exam');
  expect(d.tick(100_000)).toBeNull(); // no moment over a preview
  expect(d.setState('noted', 4)).toBe('noted');
});

test('momentNow starts a moment on the next tick, only while studying', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  d.momentNow(10);
  expect(d.tick(11)).toBe('study_page');
  const e = new AnimDirector(r);
  e.setState('exam', 0);
  e.momentNow(10);
  expect(e.tick(11)).toBeNull();
});

test('preview during asking, then leaving asking: no hand-down from a pose it never had', () => {
  const d = new AnimDirector(r);
  d.setState('asking', 0);
  d.preview('failed', 1);
  expect(d.setState('studying', 2)).toBe('studying');
  expect(d.onEnd('raise_hand_out', 3)).toBeNull();
});

test('a looping preview ends after its length', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.preview('exam', 1_000, 4_000)).toBe('exam');
  expect(d.tick(4_999)).toBeNull();
  expect(d.tick(5_000)).toBe('studying');
  expect(d.tick(5_001)).toBeNull(); // fresh wait after the preview
  expect(d.tick(35_000)).toBe('study_page');
});

test('a looping preview while asking returns to the raised hand', () => {
  const d = new AnimDirector(r);
  d.setState('asking', 0);
  d.preview('idle', 10, 1_500);
  expect(d.tick(1_510)).toBe('raise_hand_hold');
});

// ---- dozing, wake, boop ----
import { faceAction } from '../src/lib/companion/animation';

test('into dozing plays doze_in', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.setState('dozing', 1)).toBe('doze_in');
});

test('a question while dozing: wake first, then the hand', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  expect(d.setState('asking', 1)).toBe('wake');
  expect(d.onEnd('wake', 2)).toBe('raise_hand_in');
});

test('woken by a face click: wake, the idle look, then studying', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  expect(d.faceClick()).toBeNull(); // the controller's wake changes the state
  expect(d.setState('studying', 11)).toBe('wake');
  expect(d.onEnd('wake', 1_000)).toBe('idle');
  expect(d.tick(6_499)).toBeNull();
  expect(d.tick(6_500)).toBe('studying');
});

test('woken by activity: wake, then studying', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  expect(d.setState('studying', 1)).toBe('wake');
  expect(d.onEnd('wake', 2)).toBe('studying');
});

test('a state change during wake waits for it', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  d.setState('studying', 1);
  expect(d.setState('noted', 2)).toBeNull();
  expect(d.onEnd('wake', 3)).toBe('noted');
});

test('boop while studying, then the idle look, then studying', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.faceClick()).toBe('boop');
  expect(d.onEnd('boop', 1_000)).toBe('idle');
  expect(d.tick(6_499)).toBeNull();
  expect(d.tick(6_500)).toBe('studying');
});

test('a face click during the look boops again', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  d.faceClick();
  d.onEnd('boop', 1_000);
  expect(d.faceClick()).toBe('boop');
  expect(d.tick(6_500)).toBeNull(); // the old look is gone
  expect(d.onEnd('boop', 3_000)).toBe('idle');
  expect(d.tick(8_500)).toBe('studying');
});

test('boop in the exam goes straight back to the exam', () => {
  const d = new AnimDirector(r);
  d.setState('exam', 0);
  expect(d.faceClick()).toBe('boop');
  expect(d.onEnd('boop', 2)).toBe('exam');
});

test('no moment during the boop or the look; a fresh wait after it', () => {
  const d = new AnimDirector(r); // moment due at 30 s
  d.setState('studying', 0);
  d.faceClick();
  expect(d.tick(30_000)).toBeNull();
  d.onEnd('boop', 30_100);
  expect(d.tick(31_000)).toBeNull();
  expect(d.tick(35_600)).toBe('studying');
  expect(d.tick(35_700)).toBeNull();
  expect(d.tick(65_600)).toBe('study_page');
});

test('a question during the look wins at once', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  d.faceClick();
  d.onEnd('boop', 1_000);
  expect(d.setState('asking', 2_000)).toBe('raise_hand_in');
  expect(d.tick(7_000)).toBeNull();
});

test('faceAction per state', () => {
  const states = ['idle', 'studying', 'exam', 'dozing', 'asking', 'noted', 'passed', 'failed'] as const;
  expect(states.map(faceAction)).toEqual(['boop', 'boop', 'boop', 'wake', 'menu', 'menu', 'menu', 'menu']);
});

test('face-click wake, boop during the wake, then a question and Later: back to studying, no stray look', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  d.faceClick(); // wake by click
  expect(d.setState('studying', 11)).toBe('wake');
  expect(d.faceClick()).toBe('boop'); // double-tap during the wake
  expect(d.onEnd('boop', 1_500)).toBe('idle');
  expect(d.tick(7_000)).toBe('studying');
  expect(d.setState('asking', 8_000)).toBe('raise_hand_in');
  expect(d.setState('studying', 9_000)).toBe('raise_hand_out');
  expect(d.onEnd('raise_hand_out', 9_200)).toBe('studying');
});

test('a preview during a face-click wake leaves no stray look either', () => {
  const d = new AnimDirector(r);
  d.setState('dozing', 0);
  d.faceClick();
  d.setState('studying', 11);
  d.preview('exam', 20, 4_000);
  d.tick(4_020);
  d.setState('asking', 5_000);
  d.setState('studying', 6_000);
  expect(d.onEnd('raise_hand_out', 6_200)).toBe('studying');
});

// ---- drowsy ----
test('studying ↔ drowsy are cuts; drowsy → dozing nods off', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.setState('drowsy', 60_000)).toBe('drowsy');
  expect(d.setState('studying', 61_000)).toBe('studying');
  d.setState('drowsy', 120_000);
  expect(d.setState('dozing', 300_000)).toBe('doze_in');
});

test('no moments while drowsy', () => {
  const d = new AnimDirector(r);
  d.setState('drowsy', 0);
  expect(d.tick(100_000)).toBeNull();
});

test('a face click while drowsy boops; the click is input, so studying comes during the boop and the look still plays', () => {
  expect(faceAction('drowsy')).toBe('boop');
  const d = new AnimDirector(r);
  d.setState('drowsy', 0);
  expect(d.faceClick()).toBe('boop');
  expect(d.setState('studying', 900)).toBeNull(); // next activity tick: no cut
  expect(d.onEnd('boop', 1_100)).toBe('idle');
  expect(d.tick(6_599)).toBeNull();
  expect(d.tick(6_600)).toBe('studying');
});

// ---- review minors ----
test('a page turn running at the 60 s mark finishes before drowsy', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.tick(30_000)).toBe('study_page');
  expect(d.setState('drowsy', 30_200)).toBeNull();
  expect(d.onEnd('study_page', 30_700)).toBe('drowsy');
});

test('a look-up running at the 60 s mark finishes before drowsy', () => {
  const d = new AnimDirector(r75); // look-up at 50 s
  d.setState('studying', 0);
  expect(d.tick(50_000)).toBe('idle');
  expect(d.setState('drowsy', 51_000)).toBeNull();
  expect(d.tick(52_999)).toBeNull();
  expect(d.tick(53_000)).toBe('drowsy');
  expect(d.tick(200_000)).toBeNull(); // no moments while drowsy
});

test('a face click while waiting boops', () => {
  expect(faceAction('waiting')).toBe('boop');
});

test('waiting plays its own loop', () => {
  expect(baseTag('waiting')).toBe('waiting');
  const d = new AnimDirector(() => 0.5);
  expect(d.setState('waiting', 0)).toBe('waiting');
});

test('a boop while waiting comes back to waiting after the look', () => {
  const d = new AnimDirector(() => 0.5);
  d.setState('waiting', 0);
  expect(d.faceClick()).toBe('boop');
  expect(d.onEnd('boop', 1000)).toBe('idle');
  expect(d.tick(1000 + BOOP_LOOK_MS)).toBe('waiting');
});

// ---- desk action items: two moment pools, item moments, clicks ----

/** Returns the values in order, then repeats them. */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length];
};
const WAIT = 0.25; // 22.5 s, so a tick at DUE is past it
const DUE = 30_000;

test('pool constants from the design', () => {
  expect(MOMENT_ITEM_CHANCE).toBe(1 / 3);
  // order is free (the pick is even); this one keeps rng 0.25 → page and 0.75 → look-up in older tests
  expect(CLASSIC_MOMENTS).toEqual(['scratch', 'page', 'twirl', 'look']);
});

test('with a desk item: the item pool wins under 1/3, else an even pick from the classic list', () => {
  const pick = (...v: number[]) => {
    const d = new AnimDirector(seq(WAIT, ...v));
    d.setDeskMoment('moment_mug', 0);
    d.setState('studying', 0);
    return d.tick(DUE);
  };
  expect(pick(0.2)).toBe('moment_mug');
  expect(pick(0.5, 0.25)).toBe('study_page');
  expect(pick(0.5, 0.75)).toBe('idle'); // look-up
});

test('with no desk item the classic pick is unchanged', () => {
  for (const [v, tag] of [[0.25, 'study_page'], [0.75, 'idle']] as const) {
    const d = new AnimDirector(() => v);
    d.setState('studying', 0);
    expect(d.tick(v === 0.25 ? 30_000 : 50_000)).toBe(tag);
  }
});

test('an item moment ends like the page turn: back to studying and a new wait', () => {
  const d = new AnimDirector(seq(WAIT, 0.1, WAIT));
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  expect(d.tick(DUE)).toBe('moment_mug');
  expect(d.tick(DUE + 50_000)).toBeNull(); // a one-shot: only its end finishes it
  expect(d.onEnd('moment_mug', DUE + 2_500)).toBe('studying');
  expect(d.tick(DUE + 2_500 + 22_499)).toBeNull();
  expect(d.tick(DUE + 2_500 + 22_500)).not.toBeNull();
});

test('drowsy arriving during an item moment: its end plays drowsy', () => {
  const d = new AnimDirector(seq(WAIT, 0.1));
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  d.tick(DUE);
  expect(d.setState('drowsy', DUE + 100)).toBeNull();
  expect(d.onEnd('moment_mug', DUE + 2_500)).toBe('drowsy');
});

test('itemClick plays the moment in boop states and returns to that state', () => {
  for (const [s, base] of [['studying', 'studying'], ['drowsy', 'drowsy'], ['idle', 'idle'], ['exam', 'exam'], ['waiting', 'waiting']] as const) {
    const d = new AnimDirector(() => WAIT);
    d.setDeskMoment('moment_mug', 0);
    d.setState(s, 0);
    expect(d.itemClick(), s).toBe('moment_mug');
    expect(d.onEnd('moment_mug', 2_500), s).toBe(base);
  }
});

test('itemClick does nothing in menu states, while dozing, or with no desk item', () => {
  for (const s of ['asking', 'noted', 'passed', 'failed', 'dozing'] as const) {
    const d = new AnimDirector(() => WAIT);
    d.setDeskMoment('moment_mug', 0);
    d.setState(s, 0);
    expect(d.itemClick(), s).toBeNull();
  }
  const d = new AnimDirector(() => WAIT);
  d.setState('studying', 0);
  expect(d.itemClick()).toBeNull();
});

test('itemClick while its moment plays does not restart it', () => {
  const d = new AnimDirector(() => WAIT);
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  expect(d.itemClick()).toBe('moment_mug');
  expect(d.itemClick()).toBeNull();
});

test('itemClick interrupts a boop look and a page turn', () => {
  const d = new AnimDirector(() => WAIT);
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  d.faceClick();
  expect(d.itemClick()).toBe('moment_mug');
  expect(d.onEnd('boop', 20)).toBeNull(); // the boop was cut short: its end means nothing now
  expect(d.onEnd('moment_mug', 2_500)).toBe('studying');
});

test('taking the item off mid-moment ends it at once (back to studying); the item pool is never picked after', () => {
  const d = new AnimDirector(seq(WAIT, 0.1, WAIT, 0.9, 0.1));
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  expect(d.tick(DUE)).toBe('moment_mug');
  expect(d.setDeskMoment(null, DUE + 500)).toBe('studying');
  expect(d.onEnd('moment_mug', DUE + 2_500)).toBeNull(); // already over
  expect(d.tick(DUE + 500 + 30_000)).toBe('idle'); // 0.9 goes to the classic pick (look-up), not to a pool draw
});

test("switching item mid-moment ends the old item's moment at once (no wrong prop on screen)", () => {
  const d = new AnimDirector(seq(WAIT, 0.1));
  d.setDeskMoment('moment_mug', 0);
  d.setState('exam', 0);
  expect(d.itemClick()).toBe('moment_mug');
  expect(d.setDeskMoment('moment_cat', 100)).toBe('exam');
  expect(d.onEnd('moment_mug', 2_500)).toBeNull();
});

test('setDeskMoment with the same tag, or with no item moment running, plays nothing', () => {
  const d = new AnimDirector(() => WAIT);
  d.setDeskMoment('moment_mug', 0);
  d.setState('studying', 0);
  expect(d.setDeskMoment('moment_cat', 5)).toBeNull();
  expect(d.itemClick()).toBe('moment_cat');
  expect(d.setDeskMoment('moment_cat', 20)).toBeNull();
});

test('itemClickable: only with a desk moment worn and in a boop state (else the click opens the menu)', () => {
  const d = new AnimDirector(() => WAIT);
  d.setState('studying', 0);
  expect(d.itemClickable()).toBe(false); // no desk item, or one without a moment
  d.setDeskMoment('moment_mug', 0);
  expect(d.itemClickable()).toBe(true);
  d.setState('asking', 10);
  expect(d.itemClickable()).toBe(false);
});

test('every classic moment is reachable: quarter by quarter of the rng', () => {
  for (const [v, tag] of [[0.1, 'study_scratch'], [0.3, 'study_page'], [0.6, 'study_twirl'], [0.9, 'idle']] as const) {
    const d = new AnimDirector(seq(WAIT, v));
    d.setState('studying', 0);
    expect(d.tick(DUE), String(v)).toBe(tag);
  }
});

test.each(['study_scratch', 'study_twirl'])('%s ends like the page turn: studying and a new wait, or drowsy if it came meanwhile', (tag) => {
  const v = tag === 'study_scratch' ? 0.1 : 0.6;
  const d = new AnimDirector(seq(WAIT, v, WAIT, v));
  d.setState('studying', 0);
  expect(d.tick(DUE)).toBe(tag);
  expect(d.onEnd(tag, DUE + 2_000)).toBe('studying');
  expect(d.tick(DUE + 2_000 + DUE)).toBe(tag);
  expect(d.setState('drowsy', DUE + 2_000 + DUE + 100)).toBeNull();
  expect(d.onEnd(tag, DUE + 2_000 + DUE + 1_500)).toBe('drowsy');
});

test("a classic one-shot ignores another tag's end", () => {
  const d = new AnimDirector(seq(WAIT, 0.1));
  d.setState('studying', 0);
  expect(d.tick(DUE)).toBe('study_scratch');
  expect(d.onEnd('study_twirl', DUE + 500)).toBeNull();
  expect(d.onEnd('study_page', DUE + 500)).toBeNull();
});

// ---- goofy mouth spells ----
test('goofy constants from the design', () => {
  expect([GOOFY_MIN_MS, GOOFY_MAX_MS, GOOFY_MS]).toEqual([20_000, 60_000, 3_000]);
});

test('isTwin: a tag and its goofy twin, either way round', () => {
  expect(isTwin('idle_goofy', 'idle')).toBe(true);
  expect(isTwin('studying', 'studying_goofy')).toBe(true);
  expect(isTwin('idle', 'studying')).toBe(false);
  expect(isTwin('idle', 'idle')).toBe(false);
});

test('goofy: idle swaps to idle_goofy after the wait, back after GOOFY_MS, then waits again', () => {
  const d = new AnimDirector(() => 0); // waits of 20 s
  d.setState('idle', 0);
  expect(d.tick(1)).toBeNull(); // the wait starts here
  expect(d.tick(20_000)).toBeNull();
  expect(d.tick(20_001)).toBe('idle_goofy');
  expect(d.tick(23_000)).toBeNull();
  expect(d.tick(23_001)).toBe('idle');
  expect(d.tick(23_002)).toBeNull();
  expect(d.tick(43_002)).toBe('idle_goofy');
});

test('goofy while studying; a moment due at the same time wins', () => {
  const d = new AnimDirector(() => 0); // goofy wait 20 s, moment wait 15 s
  d.setState('studying', 0);
  expect(d.tick(1)).toBeNull();
  expect(d.tick(15_000)).toBe('study_scratch'); // moment first (rng 0 picks the first classic moment)
  expect(d.onEnd('study_scratch', 17_000)).toBe('studying');
  expect(d.tick(17_001)).toBeNull(); // goofy wait (due 20 001) paused 15 000–17 001: now due at 22 002
  expect(d.tick(22_001)).toBeNull();
  expect(d.tick(22_002)).toBe('studying_goofy'); // before the next moment (32 000), not reset by it
  const e = new AnimDirector(() => 0);
  e.setState('studying', 0);
  e.tick(0); // goofy at 20 000, moment at 15 000
  expect(e.tick(25_000)).toBe('study_scratch'); // both due: the moment
});

test('a boop, a preview or a state change during a spell ends it', () => {
  const on = () => {
    const d = new AnimDirector(() => 0);
    d.setState('idle', 0);
    d.tick(0);
    expect(d.tick(20_000)).toBe('idle_goofy');
    return d;
  };
  const a = on();
  expect(a.faceClick()).toBe('boop');
  expect(a.onEnd('boop', 21_000)).toBe('idle'); // the look
  expect(a.tick(23_500)).toBeNull(); // no swap back to a goofy that ended
  const b = on();
  expect(b.preview('failed', 20_100)).toBe('failed');
  expect(b.tick(30_000)).toBeNull();
  expect(b.onEnd('failed', 30_001)).toBe('idle');
  const c = on();
  expect(c.setState('studying', 20_100)).toBe('studying');
  expect(c.tick(20_200)).toBeNull(); // fresh wait from here
  expect(c.tick(23_100)).toBeNull();
});

test('no goofy in drowsy, exam, waiting, asking or dozing', () => {
  for (const s of ['drowsy', 'exam', 'waiting', 'asking', 'dozing'] as const) {
    const d = new AnimDirector(() => 0);
    d.setState(s, 0);
    for (let t = 0; t <= 120_000; t += 1_000) {
      const tag = d.tick(t);
      expect(tag?.endsWith('_goofy') ?? false, `${s} at ${t}`).toBe(false);
    }
  }
});

test('resync after an animation error: back to the base tag, a stuck moment dropped, moments scheduled again', () => {
  const d = new AnimDirector(r);
  d.setState('studying', 0);
  expect(d.tick(22_500)).toBe('study_page'); // its end never comes (the tag failed to play)
  expect(d.tick(60_000)).toBeNull();
  expect(d.resync(60_000)).toBe('studying');
  expect(d.tick(60_000 + 22_499)).toBeNull();
  expect(d.tick(60_000 + 22_500)).toBe('study_page');
});

test('resync while asking raises the hand again; before any state, nothing', () => {
  expect(new AnimDirector(r).resync(0)).toBeNull();
  const d = new AnimDirector(r);
  d.setState('asking', 0);
  expect(d.resync(10)).toBe('raise_hand_in');
});
