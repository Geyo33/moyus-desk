import { expect, test } from 'vitest';
import { companionState, type StateInput } from '../src/lib/study/companionState';

const T = 1_000_000;
const none: StateInput = { examRunning: false, reveal: null, bubbleUp: false, notedAt: null, studying: false, dozing: false, drowsy: false, waiting: false };

test('exam wins over everything', () => {
  expect(companionState({ examRunning: true, reveal: { passed: true, at: T }, bubbleUp: true, notedAt: T, studying: true, dozing: true, drowsy: true, waiting: true }, T)).toBe('exam');
});

test('passed / failed for 6 s after the reveal', () => {
  expect(companionState({ ...none, reveal: { passed: true, at: T } }, T + 5_999)).toBe('passed');
  expect(companionState({ ...none, reveal: { passed: false, at: T } }, T + 5_999)).toBe('failed');
  expect(companionState({ ...none, reveal: { passed: true, at: T }, studying: true }, T + 6_000)).toBe('studying');
});

test('asking, then noted for 2 s, then studying, then idle', () => {
  expect(companionState({ ...none, bubbleUp: true, notedAt: T }, T)).toBe('asking');
  expect(companionState({ ...none, notedAt: T, studying: true }, T + 1_999)).toBe('noted');
  expect(companionState({ ...none, notedAt: T, studying: true }, T + 2_000)).toBe('studying');
  expect(companionState(none, T)).toBe('idle');
});

test('dozing wins over studying and idle; asking, noted, exam and results win over dozing', () => {
  const doz = { ...none, dozing: true, studying: true };
  expect(companionState(doz, T)).toBe('dozing');
  expect(companionState({ ...none, dozing: true }, T)).toBe('dozing');
  expect(companionState({ ...doz, bubbleUp: true }, T)).toBe('asking');
  expect(companionState({ ...doz, notedAt: T }, T)).toBe('noted');
  expect(companionState({ ...doz, examRunning: true }, T)).toBe('exam');
  expect(companionState({ ...doz, reveal: { passed: false, at: T } }, T)).toBe('failed');
});

test('drowsy only while studying; dozing, noted, asking and exam win over it', () => {
  const dr = { ...none, drowsy: true, studying: true };
  expect(companionState(dr, T)).toBe('drowsy');
  expect(companionState({ ...none, drowsy: true }, T)).toBe('idle');
  expect(companionState({ ...dr, dozing: true }, T)).toBe('dozing');
  expect(companionState({ ...dr, notedAt: T }, T)).toBe('noted');
  expect(companionState({ ...dr, bubbleUp: true }, T)).toBe('asking');
  expect(companionState({ ...dr, examRunning: true }, T)).toBe('exam');
});

test('waiting: after exam and the result moment, before asking and everything else', () => {
  const w = { ...none, waiting: true, studying: true, bubbleUp: true, notedAt: T, dozing: true };
  expect(companionState(w, T)).toBe('waiting');
  expect(companionState({ ...w, examRunning: true }, T)).toBe('exam');
  expect(companionState({ ...w, reveal: { passed: true, at: T } }, T)).toBe('passed');
});
