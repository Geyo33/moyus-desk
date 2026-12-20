// Exam phase progress (game-design spec § Study cycle and exam). Pure: one step per activity tick.
import { EXAM_MS_PER_EXERCISE, EXAM_MS_PER_EXERCISE_FAST } from '../config';
import type { Settings } from '../settings';
import type { TickInput } from './trigger';

export function examDurationMs(itemCount: number, fast: boolean): number {
  return itemCount * (fast ? EXAM_MS_PER_EXERCISE_FAST : EXAM_MS_PER_EXERCISE);
}

/** With "Short exam" on, the exam runs at 1 s per exercise. */
export function isFastExam(s: Pick<Settings, 'fastExam'>): boolean {
  return s.fastExam;
}

/** Grows only while the companion can be seen. Being away (idle input) doesn't pause it. */
export function stepExam(examMs: number, gapMs: number, t: TickInput, menuOpen: boolean): number {
  return !t.hidden && !t.steppedBack && !menuOpen ? examMs + gapMs : examMs;
}

export function examPct(examMs: number, durationMs: number): number {
  if (durationMs <= 0) return 100;
  return Math.min(100, Math.floor((100 * examMs) / durationMs));
}
