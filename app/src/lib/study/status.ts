// What the companion window shows about the study state, and the tray tooltip text. Pure.
import { problemText } from '../providers/errors';
import type { ErrorKind } from '../providers/types';
import { STOP_KINDS } from './backoff';
import type { StateInput } from './companionState';
import { nextMidnight } from './dates';

/** An exam whose phase is over and whose grades haven't come yet. */
export type WaitingInfo = {
  examId: number;
  /** The last attempt's error; null before the first attempt failed. */
  error: ErrorKind | null;
  /** Next automatic attempt (ms epoch); null = none planned. */
  nextRetryAt: number | null;
  /** A request for it is on its way now. */
  inFlight: boolean;
};

export type CompanionStatus = {
  bubble: { lessonTitle: string } | null;
  /** Queued items of the active topic. */
  queued: number;
  /** null = no active topic, no open cycle, or an exam running (the exam bar replaces it). */
  progress: { answered: number; total: number } | null;
  dndUntil: string | null;
  /** The exam phase is running. */
  exam: { pct: number } | null;
  /**
   * The active topic's revealed exam whose results weren't opened yet. points: paid at reveal (null
   * on old exams); unlocked: names of milestone items this exam unlocked.
   */
  /** bonus: the one-time first-pass bonus, or null. */
  result: { examId: number; passed: boolean; score: number; points: number | null; bonus: number | null; unlocked: string[] } | null;
  /** The active topic's waiting exam. */
  waiting: WaitingInfo | null;
  /** Waiting exams of other topics. */
  waitingOthers: number;
  /** A milestone item was unlocked since the Wardrobe was last opened (menu dot). */
  wardrobeNew: boolean;
  /** What the page needs to pick the companion state. */
  state: StateInput;
};

export const EMPTY_STATUS: CompanionStatus = {
  bubble: null,
  queued: 0,
  progress: null,
  dndUntil: null,
  exam: null,
  result: null,
  waiting: null,
  waitingOthers: 0,
  wardrobeNew: false,
  state: { examRunning: false, reveal: null, bubbleUp: false, notedAt: null, studying: false, dozing: false, drowsy: false, waiting: false },
};

/** Nothing uses the bubble's place beside Moyu, and no exam runs. */
export function bubbleSpotFree(s: CompanionStatus): boolean {
  return !s.bubble && !s.result && !s.waiting && !s.exam;
}

/** "until 14:30", "until tomorrow" (ends at a later local midnight), or null when off. */
export function dndLabel(until: string | null, now: Date): string | null {
  if (until === null) return null;
  const d = new Date(until);
  const midnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0;
  if (midnight && d.getTime() >= nextMidnight(now).getTime()) return 'until tomorrow';
  const p = (n: number) => String(n).padStart(2, '0');
  return `until ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Dev bar text: "study 3:20 / 15:00". */
export function studyLabel(studyMs: number, intervalMs: number): string {
  const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  return `study ${mmss(studyMs)} / ${mmss(intervalMs)}`;
}

/** "under a minute" / "5 min" until `atMs`. */
function eta(atMs: number, nowMs: number): string {
  const left = atMs - nowMs;
  return left < 60_000 ? 'under a minute' : `${Math.ceil(left / 60_000)} min`;
}

/** The problem in plain words, for the waiting bubble and the library row. */
export function waitingText(w: WaitingInfo, nowMs: number): string {
  if (w.inFlight || w.error === null) return 'Grading your answers…';
  if (w.error === 'not_configured') return 'Connect a provider to finish this exam';
  if (w.error === 'usage_limit') return "Your ChatGPT plan's usage limit is reached";
  const retry = w.nextRetryAt !== null ? `retrying in ${eta(w.nextRetryAt, nowMs)}` : null;
  if (w.error === 'network') return retry ? `Offline, ${retry}` : 'Offline';
  const text = `Can't grade: ${problemText(w.error)}`;
  return retry ? `${text}, ${retry}` : text;
}

/** Only the user can fix it: offer the Provider view. */
export function needsProvider(w: WaitingInfo): boolean {
  return !w.inFlight && w.error !== null && STOP_KINDS.has(w.error);
}

export function trayTooltip(s: CompanionStatus, now: Date): string {
  const parts = ["Moyu's Desk"];
  if (s.bubble) parts.push('has a question');
  if (s.exam) parts.push('taking the exam');
  // No countdown here: the tooltip would change every minute.
  if (s.waiting) parts.push(needsProvider(s.waiting) ? `waiting for results (${waitingText(s.waiting, now.getTime())})` : 'waiting for results');
  if (s.waitingOthers > 0) parts.push(`${s.waitingOthers} more waiting`);
  if (s.result) parts.push('results are in');
  if (s.queued > 0) parts.push(`${s.queued} queued`);
  const dnd = dndLabel(s.dndUntil, now);
  if (dnd) parts.push(`quiet ${dnd}`);
  return parts.join(' · ');
}

/** The notice for a menu or tray command that failed. Rust's "panel still closing" is a retry, not an error. */
export function failureNotice(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (text.includes('panel still closing')) return 'One moment, then try again.';
  const short = text.length > 80 ? `${text.slice(0, 79)}…` : text;
  return `Couldn't do that: ${short}`;
}
