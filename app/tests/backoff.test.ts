import { describe, expect, test } from 'vitest';
import { nextRetryAt, STOP_KINDS } from '../src/lib/study/backoff';

const t0 = new Date(2026, 11, 4, 10, 0, 0);
const min = (m: number) => new Date(t0.getTime() + m * 60_000);

describe('nextRetryAt', () => {
  test('1, 2, 5, 15, 30, then 60 minutes', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((n) => nextRetryAt(n, 'network', undefined, t0))).toEqual([min(1), min(2), min(5), min(15), min(30), min(60), min(60)]);
  });
  test('a longer Retry-After wins; a shorter one does not', () => {
    expect(nextRetryAt(1, 'rate_limit', 300, t0)).toEqual(min(5));
    expect(nextRetryAt(3, 'rate_limit', 10, t0)).toEqual(min(5));
  });
  test('stop kinds: no automatic retry', () => {
    for (const k of ['bad_key', 'unknown_model', 'quota', 'not_configured', 'usage_limit', 'signed_out'] as const) {
      expect(STOP_KINDS.has(k)).toBe(true);
      expect(nextRetryAt(1, k, undefined, t0)).toBeNull();
    }
  });
  test('invalid replies and server errors are retried', () => {
    expect(nextRetryAt(1, 'invalid_reply', undefined, t0)).toEqual(min(1));
    expect(nextRetryAt(2, 'server', undefined, t0)).toEqual(min(2));
  });
});
