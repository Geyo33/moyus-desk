import { expect, test } from 'vitest';
import { examDurationMs, examPct, isFastExam, stepExam } from '../src/lib/study/exam';

const visible = { idleMs: 0, fullscreen: false, steppedBack: false, hidden: false };

test('duration: 6 s per exercise, 1 s when fast', () => {
  expect(examDurationMs(10, false)).toBe(60_000);
  expect(examDurationMs(10, true)).toBe(10_000);
});

test('advances only while visible', () => {
  expect(stepExam(0, 1000, visible, false)).toBe(1000);
  expect(stepExam(0, 1000, { ...visible, hidden: true }, false)).toBe(0);
  expect(stepExam(0, 1000, { ...visible, steppedBack: true }, false)).toBe(0);
  expect(stepExam(0, 1000, visible, true)).toBe(0);
});

test('being away does not pause it', () => {
  expect(stepExam(500, 1000, { ...visible, idleMs: 600_000 }, false)).toBe(1500);
});

test('pct floors and caps at 100', () => {
  expect(examPct(30_000, 60_000)).toBe(50);
  expect(examPct(29_999, 60_000)).toBe(49);
  expect(examPct(70_000, 60_000)).toBe(100);
});

test('short exam follows its setting in every build; the dev interval has no say', () => {
  expect(isFastExam({ fastExam: true })).toBe(true);
  expect(isFastExam({ fastExam: false })).toBe(false);
});
