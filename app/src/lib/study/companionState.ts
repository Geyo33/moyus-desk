// Which state the companion is in (game-design spec § Companion). Pure.
import { NOTED_MS, RESULT_STATE_MS } from '../config';

export type CompanionStateName = 'idle' | 'studying' | 'asking' | 'noted' | 'exam' | 'passed' | 'failed' | 'dozing' | 'drowsy' | 'waiting';
export type StateInput = {
  examRunning: boolean;
  /** The reveal this session (ms epoch). */
  reveal: { passed: boolean; at: number } | null;
  /** The question bubble only, not the result bubble. */
  bubbleUp: boolean;
  /** Last answer (ms epoch). */
  notedAt: number | null;
  /** Active topic with an open cycle. */
  studying: boolean;
  /** Asleep (see doze.ts). */
  dozing: boolean;
  /** No input for ACTIVE_WINDOW_MS: study time stopped building (shown only while studying). */
  drowsy: boolean;
  /** The active topic's exam phase is over and its grades haven't come yet. */
  waiting: boolean;
};

/** The first that applies wins: exam, passed/failed, waiting, asking, noted, dozing, drowsy, studying, idle. */
export function companionState(i: StateInput, nowMs: number): CompanionStateName {
  if (i.examRunning) return 'exam';
  if (i.reveal && nowMs - i.reveal.at < RESULT_STATE_MS) return i.reveal.passed ? 'passed' : 'failed';
  if (i.waiting) return 'waiting';
  if (i.bubbleUp) return 'asking';
  if (i.notedAt !== null && nowMs - i.notedAt < NOTED_MS) return 'noted';
  if (i.dozing) return 'dozing';
  if (i.drowsy && i.studying) return 'drowsy';
  return i.studying ? 'studying' : 'idle';
}
