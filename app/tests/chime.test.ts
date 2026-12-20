// The audio context is suspended shortly after the last sound ends, so no open audio stream keeps
// Windows from sleeping; the next sound resumes it.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

class FakeParam {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
}
class FakeNode {
  frequency = new FakeParam();
  gain = new FakeParam();
  type = '';
  connect(n: unknown) {
    return n;
  }
  start() {}
  stop() {}
}
class FakeContext {
  static made: FakeContext[] = [];
  state: AudioContextState = 'running';
  currentTime = 0;
  destination = {};
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  constructor() {
    FakeContext.made.push(this);
  }
  createOscillator() {
    return new FakeNode();
  }
  createGain() {
    return new FakeNode();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  FakeContext.made = [];
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('suspends ~300 ms after the chime ends, resumes for the next sound', async () => {
  const { playChime, playBoop } = await import('../src/lib/companion/chime');
  await playChime();
  const ctx = FakeContext.made[0];
  // the chime's last note stops at 0.02 + 0.18 + 0.33 s
  await vi.advanceTimersByTimeAsync(700);
  expect(ctx.suspend).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(300);
  expect(ctx.suspend).toHaveBeenCalledTimes(1);
  expect(ctx.state).toBe('suspended');
  expect(await playBoop()).toBe('running');
  expect(ctx.resume).toHaveBeenCalledTimes(1);
  expect(FakeContext.made).toHaveLength(1);
});

test('a new sound before the suspend pushes it back', async () => {
  const { playChime, playBoop } = await import('../src/lib/companion/chime');
  await playChime();
  const ctx = FakeContext.made[0];
  await vi.advanceTimersByTimeAsync(600);
  await playBoop();
  await vi.advanceTimersByTimeAsync(400);
  expect(ctx.suspend).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(ctx.suspend).toHaveBeenCalledTimes(1);
});

test('a sound while a suspend is still settling waits for it, then resumes', async () => {
  const { playChime, playBoop } = await import('../src/lib/companion/chime');
  await playChime();
  const ctx = FakeContext.made[0];
  let settle!: () => void;
  // a suspend that hasn't settled yet: state still says running
  ctx.suspend = vi.fn(() => new Promise<void>((r) => (settle = () => ((ctx.state = 'suspended'), r()))));
  await vi.advanceTimersByTimeAsync(1000);
  expect(ctx.suspend).toHaveBeenCalledTimes(1);
  const played = playBoop();
  settle();
  expect(await played).toBe('running');
  expect(ctx.resume).toHaveBeenCalledTimes(1);
});
