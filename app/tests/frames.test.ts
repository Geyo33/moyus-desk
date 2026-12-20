import { expect, test } from 'vitest';
import { advance, packCell, packSize, previewLength, type SheetTag } from '../src/lib/companion/frames';

const loop: SheetTag = { from: 0, to: 2, durations: [100, 100, 100], loop: true, next: null };
const once: SheetTag = { from: 0, to: 1, durations: [100, 100], loop: false, next: null };
const chain: SheetTag = { from: 0, to: 1, durations: [100, 100], loop: false, next: 'b' };

test('steps within a frame', () => expect(advance(loop, 0, 10, 50)).toEqual({ frame: 0, elapsed: 60, end: null }));
test('loops', () => expect(advance(loop, 2, 50, 60)).toEqual({ frame: 0, elapsed: 10, end: null }));
test('holds on the last frame', () => expect(advance(once, 1, 90, 20)).toEqual({ frame: 1, elapsed: 0, end: 'hold' }));
test('a one-shot crosses frames before it holds', () => expect(advance(once, 0, 0, 150)).toEqual({ frame: 1, elapsed: 50, end: null }));
test('chains to next', () => expect(advance(chain, 0, 0, 250).end).toBe('next'));
test('huge delta (hidden window) stays bounded and valid', () => {
  expect(advance(loop, 0, 0, 10 * 60_000 + 150)).toEqual({ frame: 1, elapsed: 50, end: null });
  expect(advance(once, 0, 0, 10 * 60_000)).toEqual({ frame: 1, elapsed: 0, end: 'hold' });
});

test('previewLength: one pass of a loop, plus one pass of each chained tag; null for one-shots', () => {
  const tags: Record<string, SheetTag> = {
    a: { from: 0, to: 1, durations: [100, 50], loop: false, next: 'b' },
    b: { from: 2, to: 3, durations: [200, 200], loop: true, next: null },
    c: once,
  };
  expect(previewLength(tags, 'b')).toBe(400);
  expect(previewLength(tags, 'a')).toBe(550);
  expect(previewLength(tags, 'c')).toBeNull();
});

test('packCell / packSize: cells down a column of at most 4096 px, then the next column', () => {
  expect(packCell(0, 64)).toEqual({ x: 0, y: 0 });
  expect(packCell(63, 64)).toEqual({ x: 0, y: 63 * 64 });
  expect(packCell(64, 64)).toEqual({ x: 64, y: 0 });
  expect(packCell(130, 64)).toEqual({ x: 128, y: 2 * 64 });
  expect(packSize(181, 64)).toEqual({ w: 192, h: 4096 });
  expect(packSize(5, 64)).toEqual({ w: 64, h: 320 });
});
