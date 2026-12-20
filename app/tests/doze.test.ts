import { expect, test } from 'vitest';
import { DozeTracker } from '../src/lib/study/doze';
import { DOZE_AFTER_MS, WAKE_AFTER_ACTIVE_MS } from '../src/lib/config';

const MIN = 60_000;
/** Ticks once a second from `fromS` to `toS` (inclusive), idle time from `idleAt(s)`. */
function run(d: DozeTracker, fromS: number, toS: number, idleAt: (s: number) => number, o: { canSleep?: boolean; mustWake?: boolean } = {}) {
  for (let s = fromS; s <= toS; s++) d.tick({ nowMs: s * 1000, idleMs: idleAt(s), canSleep: o.canSleep ?? true, mustWake: o.mustWake ?? false });
}

test('constants from the design', () => expect([DOZE_AFTER_MS, WAKE_AFTER_ACTIVE_MS]).toEqual([300_000, 60_000]));

test('falls asleep at 5 min of idle, not before, and only when it can sleep', () => {
  const d = new DozeTracker();
  run(d, 0, 299, (s) => s * 1000);
  expect(d.dozing).toBe(false);
  run(d, 300, 300, (s) => s * 1000);
  expect(d.dozing).toBe(true);
  const e = new DozeTracker();
  run(e, 0, 400, (s) => s * 1000, { canSleep: false });
  expect(e.dozing).toBe(false);
});

test('your input does not wake it; a minute of activity does', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  run(d, 301, 301, () => 0); // first mouse move after the break
  expect(d.dozing).toBe(true);
  run(d, 302, 359, () => 500);
  expect(d.dozing).toBe(true);
  run(d, 360, 361, () => 500);
  expect(d.dozing).toBe(false);
});

test('mustWake wakes it at once', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  expect(d.tick({ nowMs: 301_000, idleMs: 301_000, canSleep: false, mustWake: true })).toBe(true);
  expect(d.dozing).toBe(false);
});

test('after a wake with no input, a fresh 5 min of idle is needed', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  run(d, 400, 400, (s) => s * 1000, { mustWake: true }); // woken at idle 400 s
  run(d, 401, 699, (s) => s * 1000);
  expect(d.dozing).toBe(false);
  run(d, 700, 700, (s) => s * 1000);
  expect(d.dozing).toBe(true);
});

test('after a wake and then input, it sleeps again at 5 min idle', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  d.wake(); // face click at idle 300 s
  run(d, 301, 301, () => 0); // input
  run(d, 302, 601, (s) => (s - 301) * 1000);
  expect(d.dozing).toBe(true);
});

test('a 10 min gap between ticks counts at most the tick clamp as activity', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  d.tick({ nowMs: 301_000, idleMs: 0, canSleep: true, mustWake: false });
  d.tick({ nowMs: 301_000 + 10 * MIN, idleMs: 0, canSleep: true, mustWake: false });
  expect(d.dozing).toBe(true);
});

test('wake() reports a change only when dozing', () => {
  const d = new DozeTracker();
  expect(d.wake()).toBe(false);
  run(d, 0, 300, (s) => s * 1000);
  expect(d.wake()).toBe(true);
  expect(d.dozing).toBe(false);
});

test('a single mouse nudge then away again does not wake it a minute later', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  run(d, 301, 301, () => 0); // one nudge
  run(d, 302, 420, (s) => (s - 301) * 1000); // away again
  expect(d.dozing).toBe(true);
});

test('only ticks with recent input count toward waking', () => {
  const d = new DozeTracker();
  run(d, 0, 300, (s) => s * 1000);
  run(d, 301, 360, (s) => (s % 2 === 0 ? 0 : 1_000)); // in active use for a minute
  expect(d.dozing).toBe(false);
});
