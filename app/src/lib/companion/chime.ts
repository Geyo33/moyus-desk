// The companion's sounds, made with Web Audio (no sound files): the chime when it asks, the pop on a face click.
let ctx: AudioContext | null = null;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;
/** After the last sound, the context sleeps: an open audio stream can keep Windows from sleeping. */
const SUSPEND_AFTER_MS = 300;
/** A suspend still settling: its state reads 'running' until then, so a new sound waits for it. */
let suspending: Promise<void> | null = null;

/** Suspends the context SUSPEND_AFTER_MS after `endS` (context time); a newer sound pushes it back. */
function suspendAfter(endS: number) {
  clearTimeout(suspendTimer);
  const ms = Math.max(0, (endS - ctx!.currentTime) * 1000) + SUSPEND_AFTER_MS;
  suspendTimer = setTimeout(() => {
    if (!ctx) return;
    suspending = ctx.suspend().catch(() => {}).finally(() => (suspending = null));
  }, ms);
}

/** The context, made on first use and awake (after any suspend still settling). */
async function awake(): Promise<AudioContext> {
  ctx ??= new AudioContext();
  clearTimeout(suspendTimer);
  if (suspending) await suspending;
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  return ctx;
}

const NOTES = [660, 880];
const NOTE_S = 0.18;
const GAIN = 0.12;

/** Starts the chime; resolves with the audio context state ('running' means it plays). */
export async function playChime(): Promise<AudioContextState | 'unsupported'> {
  if (typeof AudioContext === 'undefined') return 'unsupported';
  ctx = await awake();
  const t0 = ctx.currentTime + 0.02;
  NOTES.forEach((freq, i) => {
    const start = t0 + i * NOTE_S;
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    // Short attack and release: no click at the edges.
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(GAIN, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_S + 0.12);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(start);
    osc.stop(start + NOTE_S + 0.15);
  });
  suspendAfter(t0 + (NOTES.length - 1) * NOTE_S + NOTE_S + 0.15);
  return ctx.state;
}

/** The face-click pop: one quiet sine blip sweeping up, about 120 ms. */
export async function playBoop(): Promise<AudioContextState | 'unsupported'> {
  if (typeof AudioContext === 'undefined') return 'unsupported';
  ctx = await awake();
  const t0 = ctx.currentTime + 0.01;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(420, t0);
  osc.frequency.exponentialRampToValueAtTime(900, t0 + 0.09);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(0.1, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.14);
  suspendAfter(t0 + 0.14);
  return ctx.state;
}
