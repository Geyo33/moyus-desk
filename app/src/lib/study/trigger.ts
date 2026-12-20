// Push trigger (game-design spec § Asking for help). Pure: one step per activity tick, no DB, no UI.
import { ACTIVE_WINDOW_MS, PAUSE_TRIGGER_MS, QUEUE_SIZE, TICK_CLAMP_MS } from '../config';
import type { Settings } from '../settings';
import { localDate, nextMidnight } from './dates';

export type TriggerState = { studyMs: number; pushesToday: number; pushDate: string; dndUntil: string | null };
export type TickInput = { idleMs: number; fullscreen: boolean; steppedBack: boolean; hidden: boolean };
export type TriggerContext = {
  bubbleUp: boolean;
  /** The panel shows an exercise (stops study time). */
  exerciseOpen: boolean;
  /** The panel shows any view (stops an ask). */
  panelOpen: boolean;
  /** Queued items of the active topic. */
  queuedCount: number;
  /** The active topic's open cycle has a pending item. */
  hasPending: boolean;
};
export type Prev = { at: Date; idleMs: number } | null;

export function emptyTrigger(now: Date): TriggerState {
  return { studyMs: 0, pushesToday: 0, pushDate: localDate(now), dndUntil: null };
}

/** Ask interval in ms: the dev seconds setting wins in dev builds only. */
export function intervalMs(s: Pick<Settings, 'askIntervalMin' | 'devIntervalSec'>, dev: boolean): number {
  return dev && s.devIntervalSec !== null ? s.devIntervalSec * 1000 : s.askIntervalMin * 60_000;
}

export function isDnd(s: TriggerState, now: Date): boolean {
  return s.dndUntil !== null && now.getTime() < new Date(s.dndUntil).getTime();
}

export function dndUntil(kind: 'hour' | 'tomorrow', now: Date): string {
  return (kind === 'hour' ? new Date(now.getTime() + 3_600_000) : nextMidnight(now)).toISOString();
}

/** Time since the previous tick, clamped to 0–TICK_CLAMP_MS. */
export function tickGapMs(prev: Prev, now: Date): number {
  if (!prev) return 0;
  return Math.min(TICK_CLAMP_MS, Math.max(0, now.getTime() - prev.at.getTime()));
}

export function step(
  s: TriggerState,
  prev: Prev,
  now: Date,
  t: TickInput,
  ctx: TriggerContext,
  /** pushesPerDay: null = no daily limit. */
  cfg: { intervalMs: number; pushesPerDay: number | null },
): { state: TriggerState; ask: boolean } {
  let next = { ...s };
  const today = localDate(now);
  if (next.pushDate !== today) next = { ...next, pushesToday: 0, pushDate: today };
  if (next.dndUntil !== null && !isDnd(next, now)) next.dndUntil = null;
  const dnd = next.dndUntil !== null;

  const active = t.idleMs < ACTIVE_WINDOW_MS;
  // Holds that last (limit reached, queue full) stop study time too: after one lifts, the next
  // ask needs a full interval, not the first pause.
  const capped = cfg.pushesPerDay !== null && next.pushesToday >= cfg.pushesPerDay;
  const queueFull = ctx.queuedCount >= QUEUE_SIZE;
  if (active && !t.fullscreen && !dnd && !capped && !queueFull && !ctx.bubbleUp && !ctx.exerciseOpen) {
    next.studyMs += tickGapMs(prev, now);
  }

  const ready = next.studyMs >= cfg.intervalMs;
  const paused = prev !== null && prev.idleMs < PAUSE_TRIGGER_MS && t.idleMs >= PAUSE_TRIGGER_MS;
  const held =
    t.fullscreen || dnd || capped || queueFull ||
    ctx.bubbleUp || ctx.panelOpen || !ctx.hasPending;
  if (ready && paused && !held) {
    return { state: { ...next, studyMs: 0, pushesToday: next.pushesToday + 1 }, ask: true };
  }
  return { state: next, ask: false };
}
