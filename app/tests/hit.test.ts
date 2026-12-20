import { expect, test } from 'vitest';
import { hitFace, hitRect, toSprite } from '../src/lib/companion/hit';

const face = { x: 18, y: 11, w: 29, h: 26 };

test('centre of the face box hits', () => expect(hitFace({ x: 32, y: 24 }, face, [])).toBe(true));
test('the box corner is outside the ellipse', () => expect(hitFace({ x: 18, y: 11 }, face, [])).toBe(false));
test('1 px outside the box misses', () => {
  expect(hitFace({ x: 17, y: 24 }, face, [])).toBe(false);
  expect(hitFace({ x: 32, y: 37 }, face, [])).toBe(false);
});
const solid = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, alpha: new Uint8Array(w * h).fill(255) });
test('inside a worn head item only still hits', () => expect(hitFace({ x: 20, y: 2 }, face, [solid(18, 0, 31, 19)])).toBe(true));
test('any of several items hits; outside all of them and the face misses', () => {
  const items = [solid(18, 0, 31, 19), solid(50, 30, 6, 6)];
  expect(hitFace({ x: 52, y: 32 }, face, items)).toBe(true);
  expect(hitFace({ x: 5, y: 45 }, face, items)).toBe(false); // e.g. the desk decor spot: not passed, so a miss
});
test("an item hits only on its opaque pixels, not its box's transparent corners", () => {
  const alpha = new Uint8Array(9);
  alpha[4] = 255; // only the centre of a 3×3 item at (55, 0)
  const items = [{ x: 55, y: 0, w: 3, h: 3, alpha }];
  expect(hitFace({ x: 56, y: 1 }, face, items)).toBe(true);
  expect(hitFace({ x: 55, y: 0 }, face, items)).toBe(false);
  expect(hitFace({ x: 57, y: 2 }, face, items)).toBe(false);
});
test('no face box: misses', () => expect(hitFace({ x: 32, y: 24 }, undefined, [])).toBe(false));


test('toSprite: CSS point → frame-local sprite pixel (2 phys at 125 %)', () => {
  const px = 2 / 1.25; // 1.6 CSS px per sprite px
  const left = 8, top = 8;
  expect(toSprite(left + 128 * px + 33 * px + 0.5, top + 44 * px + 20 * px + 0.5, left, top, px)).toEqual({ x: 33, y: 20 });
  expect(toSprite(left + 1, top + 1, left, top, px)).toEqual({ x: -128, y: -44 }); // left edge of the scene
});

test('hitRect: inside and on the edges hits, outside or no rect misses', () => {
  const r = { x: 47, y: 37, w: 8, h: 14 };
  expect(hitRect({ x: 50, y: 45 }, r)).toBe(true);
  expect(hitRect({ x: 47, y: 37 }, r)).toBe(true);
  expect(hitRect({ x: 54, y: 50 }, r)).toBe(true);
  expect(hitRect({ x: 55, y: 45 }, r)).toBe(false);
  expect(hitRect({ x: 50, y: 51 }, r)).toBe(false);
  expect(hitRect({ x: 50, y: 45 }, null)).toBe(false);
});
