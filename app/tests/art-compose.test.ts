import { expect, it } from 'vitest';
import { hairUnderHat } from '../tools/compose.mjs';

it('compose uses the renderer rule for hair under a head item', () => {
  expect(hairUnderHat({})).toBe(false);
  expect(hairUnderHat({ head: { slot: 'head' } })).toBe(true);
  expect(hairUnderHat({ head: { slot: 'head', keepsHair: true } })).toBe(false);
});

it('frameOf takes the first w×h frame of a looping strip; a still part as is', async () => {
  const { frameOf } = await import('../tools/compose.mjs');
  const { Canvas } = await import('../tools/png.mjs');
  const strip = new Canvas(6, 2);
  strip.set(1, 1, [1, 1, 1, 255]);
  strip.set(4, 0, [2, 2, 2, 255]);
  const f = frameOf(strip, { w: 3, h: 2 });
  expect([f.w, f.h]).toEqual([3, 2]);
  expect(f.get(1, 1)).toEqual([1, 1, 1, 255]);
  expect(f.get(1, 0)[3]).toBe(0);
  expect(frameOf(strip, { w: 6, h: 2 })).toBe(strip);
  expect(frameOf(strip, { w: 3, h: 2 }, 1).get(1, 0)).toEqual([2, 2, 2, 255]); // frame 1 starts at x 3
});
