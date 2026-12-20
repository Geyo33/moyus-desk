// When a failed grading attempt is tried again (core spec § Grading). Pure.
import type { ErrorKind } from '../providers/types';

/** Retrying can't fix these: automatic retries stop until the user acts (Retry now, provider saved). */
export const STOP_KINDS: ReadonlySet<ErrorKind> = new Set<ErrorKind>([
  'bad_key',
  'unknown_model',
  'quota',
  'not_configured',
  'usage_limit',
  'signed_out',
]);

/** Minutes after the 1st, 2nd, … failed attempt; every later one waits the last value. */
const SCHEDULE_MIN = [1, 2, 5, 15, 30, 60];

/**
 * `attempts`: failed attempts so far, this one included (≥ 1). A longer `Retry-After` wins.
 * Null for stop kinds.
 */
export function nextRetryAt(attempts: number, kind: ErrorKind, retryAfterSec: number | undefined, now: Date): Date | null {
  if (STOP_KINDS.has(kind)) return null;
  const i = Math.min(Math.max(attempts, 1), SCHEDULE_MIN.length) - 1;
  const ms = Math.max(SCHEDULE_MIN[i] * 60_000, (retryAfterSec ?? 0) * 1000);
  return new Date(now.getTime() + ms);
}
