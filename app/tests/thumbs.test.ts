import { expect, test } from 'vitest';
import { boxOf, thumbParts, thumbScale } from '../src/lib/panel/thumbs';
import type { ItemInfo } from '../src/lib/companion/items';

test('hair: back then main, pivots meet, box from 0,0', () => {
  const hair = {
    slot: 'hair', image: 'm.png', w: 26, h: 7, pivot: { x: 12, y: 1 },
    back: { image: 'b.png', w: 32, h: 28, pivot: { x: 14, y: 2 } },
  } as ItemInfo;
  const parts = thumbParts(hair);
  expect(parts).toEqual([
    { image: 'b.png', x: 0, y: 0, w: 32, h: 28, stripW: 32 },
    { image: 'm.png', x: 2, y: 1, w: 26, h: 7, stripW: 26 },
  ]);
  expect(boxOf(parts)).toEqual({ w: 32, h: 28 });
});

test('other items: main only at 0,0', () => {
  const hat = { slot: 'head', image: 'h.png', w: 31, h: 19, pivot: { x: 14, y: 11 } } as ItemInfo;
  expect(thumbParts(hat)).toEqual([{ image: 'h.png', x: 0, y: 0, w: 31, h: 19, stripW: 31 }]);
  expect(boxOf(thumbParts(hat))).toEqual({ w: 31, h: 19 });
});

test('thumbScale: whole physical px per sprite px (about 2 CSS px)', () => {
  expect(thumbScale(1)).toBe(2);
  expect(thumbScale(1.25) * 1.25).toBeCloseTo(3);
  expect(thumbScale(1.3) * 1.3).toBeCloseTo(3);
  expect(thumbScale(1.5) * 1.5).toBeCloseTo(3);
  expect(thumbScale(2) * 2).toBeCloseTo(4);
});

test('a looping item: one frame wide, the strip width kept for the image', () => {
  const mug = { slot: 'deskAction', image: 'mug.png', w: 10, h: 9, pivot: { x: 4, y: 8 }, frames: [100, 100, 100] } as ItemInfo;
  expect(thumbParts(mug)).toEqual([{ image: 'mug.png', x: 0, y: 0, w: 10, h: 9, stripW: 30 }]);
  expect(boxOf(thumbParts(mug))).toEqual({ w: 10, h: 9 });
});
