import { describe, expect, test } from 'vitest';
import {
  dndUntil, emptyTrigger, intervalMs, isDnd, step, tickGapMs,
  type Prev, type TickInput, type TriggerContext, type TriggerState,
} from '../src/lib/study/trigger';

const T0 = new Date(2026, 10, 23, 10, 0, 0);
const at = (sec: number) => new Date(T0.getTime() + sec * 1000);
const CFG = { intervalMs: 5_000, pushesPerDay: 8 };
const TICK: TickInput = { idleMs: 0, fullscreen: false, steppedBack: false, hidden: false };
const CTX: TriggerContext = { bubbleUp: false, exerciseOpen: false, panelOpen: false, queuedCount: 0, hasPending: true };

/** Runs ticks one second apart starting at `from` seconds; returns the last state and every ask. */
function run(s: TriggerState, ticks: Partial<TickInput>[], ctx: Partial<TriggerContext> = {}, from = 0, prev: Prev = null) {
  const asks: number[] = [];
  ticks.forEach((t, i) => {
    const now = at(from + i);
    const tick = { ...TICK, ...t };
    const r = step(s, prev, now, tick, { ...CTX, ...ctx }, CFG);
    s = r.state;
    if (r.ask) asks.push(i);
    prev = { at: now, idleMs: tick.idleMs };
  });
  return { s, asks, prev };
}
const active = (n: number, t: Partial<TickInput> = {}) => Array.from({ length: n }, () => ({ ...t, idleMs: 0 }));

describe('trigger: study time', () => {
  test('builds one second per active tick', () => {
    expect(run(emptyTrigger(T0), active(4)).s.studyMs).toBe(3_000); // first tick has no gap
  });

  test('does not build when idle for 60 s or more', () => {
    expect(run(emptyTrigger(T0), active(4, { idleMs: 60_000 }).map((t) => ({ ...t, idleMs: 60_000 }))).s.studyMs).toBe(0);
  });

  test('does not build in fullscreen', () => {
    expect(run(emptyTrigger(T0), active(4, { fullscreen: true })).s.studyMs).toBe(0);
  });

  test('does not build in do-not-disturb', () => {
    const s = { ...emptyTrigger(T0), dndUntil: at(3600).toISOString() };
    expect(run(s, active(4)).s.studyMs).toBe(0);
  });

  test('does not build with a bubble up', () => {
    expect(run(emptyTrigger(T0), active(4), { bubbleUp: true }).s.studyMs).toBe(0);
  });

  test('does not build with an exercise open', () => {
    expect(run(emptyTrigger(T0), active(4), { exerciseOpen: true, panelOpen: true }).s.studyMs).toBe(0);
  });

  test('no daily limit: study time builds and asks however many were asked today', () => {
    let s: TriggerState = { ...emptyTrigger(T0), pushesToday: 999 };
    const asks: number[] = [];
    let prev: Prev = null;
    for (let i = 0; i < 12; i++) {
      const now = at(i);
      const tick = { ...TICK, idleMs: i < 8 ? 0 : (i - 7) * 1000 };
      const r = step(s, prev, now, tick, CTX, { ...CFG, pushesPerDay: null });
      s = r.state;
      if (r.ask) asks.push(i);
      prev = { at: now, idleMs: tick.idleMs };
    }
    expect(asks.length).toBe(1);
  });

  test('does not build once the daily limit is reached', () => {
    expect(run({ ...emptyTrigger(T0), pushesToday: 8 }, active(4)).s.studyMs).toBe(0);
  });

  test('does not build while the queue is full', () => {
    expect(run(emptyTrigger(T0), active(4), { queuedCount: 3 }).s.studyMs).toBe(0);
  });

  test('still builds while hidden', () => {
    expect(run(emptyTrigger(T0), active(4, { hidden: true })).s.studyMs).toBe(3_000);
  });

  test('still builds with the library or settings open', () => {
    expect(run(emptyTrigger(T0), active(4), { panelOpen: true }).s.studyMs).toBe(3_000);
  });

  test('a 10-minute gap between ticks adds 2 s', () => {
    const prev: Prev = { at: T0, idleMs: 0 };
    const r = step(emptyTrigger(T0), prev, at(600), TICK, CTX, CFG);
    expect(r.state.studyMs).toBe(2_000);
  });

  test('tickGapMs: 0 without a previous tick, never negative', () => {
    expect(tickGapMs(null, T0)).toBe(0);
    expect(tickGapMs({ at: at(5), idleMs: 0 }, T0)).toBe(0);
  });
});

describe('trigger: asking', () => {
  const ready = () => ({ ...emptyTrigger(T0), studyMs: 5_000 });

  test('no ask while input continues or the pause is short', () => {
    const { asks } = run(ready(), [{ idleMs: 0 }, { idleMs: 1_000 }, { idleMs: 2_000 }, { idleMs: 3_000 }]);
    expect(asks).toEqual([]);
  });

  test('asks on the tick where idle reaches 4 s, once', () => {
    expect(run(ready(), [{ idleMs: 0 }, { idleMs: 3_000 }, { idleMs: 4_000 }, { idleMs: 5_000 }]).asks).toEqual([2]);
    const { s } = run(ready(), [{ idleMs: 0 }, { idleMs: 3_000 }, { idleMs: 4_000 }]);
    expect(s.studyMs).toBe(0);
    expect(s.pushesToday).toBe(1);
  });

  test('not ready: no ask at a pause', () => {
    const { asks } = run(emptyTrigger(T0), [{ idleMs: 3_000 }, { idleMs: 4_000 }]);
    expect(asks).toEqual([]);
  });

  const pause: Partial<TickInput>[] = [{ idleMs: 3_000 }, { idleMs: 4_000 }];
  const blocked: [string, Partial<TickInput>, Partial<TriggerContext>, Partial<TriggerState>][] = [
    ['fullscreen', { fullscreen: true }, {}, {}],
    ['do-not-disturb', {}, {}, { dndUntil: at(3600).toISOString() }],
    ['daily cap', {}, {}, { pushesToday: 8 }],
    ['queue full', {}, { queuedCount: 3 }, {}],
    ['bubble up', {}, { bubbleUp: true }, {}],
    ['panel open', {}, { panelOpen: true }, {}],
    ['nothing pending', {}, { hasPending: false }, {}],
  ];
  test.each(blocked)('no ask when %s', (_name, t, ctx, st) => {
    const { asks } = run({ ...ready(), ...st }, pause.map((p) => ({ ...p, ...t })), ctx);
    expect(asks).toEqual([]);
  });

  test('asks while hidden', () => {
    const { asks } = run(ready(), pause.map((p) => ({ ...p, hidden: true })));
    expect(asks).toEqual([1]);
  });
});

describe('trigger: days and do-not-disturb', () => {
  test('a new day resets the push count', () => {
    const s = { ...emptyTrigger(T0), pushesToday: 8, pushDate: '2026-11-22' };
    const r = step(s, null, T0, TICK, CTX, CFG);
    expect(r.state.pushesToday).toBe(0);
    expect(r.state.pushDate).toBe('2026-11-23');
  });

  test('do-not-disturb ends on time', () => {
    const s = { ...emptyTrigger(T0), dndUntil: at(-1).toISOString() };
    expect(isDnd(s, T0)).toBe(false);
    expect(step(s, null, T0, TICK, CTX, CFG).state.dndUntil).toBeNull();
    expect(isDnd({ ...s, dndUntil: at(60).toISOString() }, T0)).toBe(true);
  });

  test('dndUntil: one hour, or the next local midnight', () => {
    const late = new Date(2026, 10, 23, 22, 10);
    expect(dndUntil('hour', late)).toBe(new Date(2026, 10, 23, 23, 10).toISOString());
    expect(dndUntil('tomorrow', late)).toBe(new Date(2026, 10, 24, 0, 0).toISOString());
  });
});

describe('trigger: interval', () => {
  test('dev seconds only in dev builds', () => {
    expect(intervalMs({ askIntervalMin: 15, devIntervalSec: 5 }, true)).toBe(5_000);
    expect(intervalMs({ askIntervalMin: 15, devIntervalSec: 5 }, false)).toBe(900_000);
    expect(intervalMs({ askIntervalMin: 15, devIntervalSec: null }, true)).toBe(900_000);
  });
});
