import { describe, expect, test } from 'vitest';
import { bubbleSpotFree, dndLabel, failureNotice, EMPTY_STATUS, needsProvider, studyLabel, trayTooltip, waitingText, type CompanionStatus, type WaitingInfo } from '../src/lib/study/status';

const now = new Date(2026, 10, 23, 13, 30);
const EMPTY: CompanionStatus = EMPTY_STATUS;

describe('status text', () => {
  test('empty status: just the app name', () => {
    expect(trayTooltip(EMPTY, now)).toBe("Moyu's Desk");
  });

  test('every part, in order', () => {
    const s: CompanionStatus = {
      ...EMPTY,
      bubble: { lessonTitle: 'Past tense' },
      queued: 2,
      progress: { answered: 3, total: 10 },
      dndUntil: new Date(2026, 10, 23, 14, 30).toISOString(),
    };
    expect(trayTooltip(s, now)).toBe("Moyu's Desk · has a question · 2 queued · quiet until 14:30");
  });

  test('exam and result parts come after the question', () => {
    expect(trayTooltip({ ...EMPTY, exam: { pct: 40 } }, now)).toBe("Moyu's Desk · taking the exam");
    expect(trayTooltip({ ...EMPTY, result: { examId: 1, passed: true, score: 0.8, points: null, bonus: null, unlocked: [] }, queued: 1 }, now)).toBe(
      "Moyu's Desk · results are in · 1 queued",
    );
  });

  test('a midnight end reads "tomorrow"', () => {
    const s = { ...EMPTY, dndUntil: new Date(2026, 10, 24, 0, 0).toISOString() };
    expect(trayTooltip(s, now)).toBe("Moyu's Desk · quiet until tomorrow");
  });

  test('studyLabel: minutes and seconds of study time over the interval', () => {
    expect(studyLabel(200_000, 900_000)).toBe('study 3:20 / 15:00');
    expect(studyLabel(4_500, 5_000)).toBe('study 0:04 / 0:05');
  });

  test('dndLabel: null when off; pads the time', () => {
    expect(dndLabel(null, now)).toBeNull();
    expect(dndLabel(new Date(2026, 10, 23, 14, 5).toISOString(), now)).toBe('until 14:05');
  });
});

describe('waiting', () => {
  const nowMs = new Date(2026, 11, 4, 10).getTime();
  const w = (o: Partial<WaitingInfo>): WaitingInfo => ({ examId: 1, error: null, nextRetryAt: null, inFlight: false, ...o });

  test('waitingText', () => {
    expect(waitingText(w({ inFlight: true, error: 'network' }), nowMs)).toBe('Grading your answers…');
    expect(waitingText(w({ nextRetryAt: nowMs }), nowMs)).toBe('Grading your answers…');
    expect(waitingText(w({ error: 'not_configured' }), nowMs)).toBe('Connect a provider to finish this exam');
    expect(waitingText(w({ error: 'network', nextRetryAt: nowMs + 250_000 }), nowMs)).toBe('Offline, retrying in 5 min');
    expect(waitingText(w({ error: 'network', nextRetryAt: nowMs + 30_000 }), nowMs)).toBe('Offline, retrying in under a minute');
    expect(waitingText(w({ error: 'bad_key' }), nowMs)).toBe("Can't grade: the key was refused");
    expect(waitingText(w({ error: 'usage_limit' }), nowMs)).toBe("Your ChatGPT plan's usage limit is reached");
    expect(waitingText(w({ error: 'signed_out' }), nowMs)).toBe("Can't grade: you're signed out of ChatGPT");
    expect(waitingText(w({ error: 'server', nextRetryAt: nowMs + 120_000 }), nowMs)).toBe(
      "Can't grade: the provider had a problem, retrying in 2 min",
    );
    expect(waitingText(w({ error: 'rate_limit', nextRetryAt: nowMs + 1_800_000 }), nowMs)).toBe("Can't grade: too many requests, retrying in 30 min");
  });

  test('needsProvider for stop kinds only', () => {
    expect(needsProvider(w({ error: 'bad_key' }))).toBe(true);
    expect(needsProvider(w({ error: 'not_configured' }))).toBe(true);
    expect(needsProvider(w({ error: 'usage_limit' }))).toBe(true);
    expect(needsProvider(w({ error: 'signed_out' }))).toBe(true);
    expect(needsProvider(w({ error: 'network' }))).toBe(false);
    expect(needsProvider(w({}))).toBe(false);
  });

  test('tray: waiting with its stop reason, and other waiting topics', () => {
    const s: CompanionStatus = { ...EMPTY, waiting: w({ error: 'bad_key' }), waitingOthers: 1 };
    const text = trayTooltip(s, now);
    expect(text).toContain("waiting for results (Can't grade: the key was refused)");
    expect(text).toContain('1 more waiting');
    expect(trayTooltip({ ...EMPTY, waiting: w({ error: 'network', nextRetryAt: 1 }) }, now)).toBe("Moyu's Desk · waiting for results");
  });
});

describe('failureNotice', () => {
  test('panel still closing asks to retry', () => {
    expect(failureNotice('panel still closing')).toBe('One moment, then try again.');
  });
  test('other errors: short text', () => {
    expect(failureNotice(new Error('disk full'))).toBe("Couldn't do that: disk full");
    expect(failureNotice('x'.repeat(200))).toHaveLength("Couldn't do that: ".length + 80);
  });
});

describe('bubbleSpotFree', () => {
  test('free with nothing up', () => expect(bubbleSpotFree(EMPTY)).toBe(true));
  test.each<[string, Partial<CompanionStatus>]>([
    ['a question', { bubble: { lessonTitle: 'x' } }],
    ['a running exam', { exam: { pct: 0 } }],
    ['a result', { result: { examId: 1, passed: true, score: 1, points: null, bonus: null, unlocked: [] } }],
    ['a waiting exam', { waiting: { examId: 1, error: null, nextRetryAt: null, inFlight: true } }],
  ])('taken by %s', (_, s) => expect(bubbleSpotFree({ ...EMPTY, ...s })).toBe(false));
});
