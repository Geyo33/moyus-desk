import { expect, it } from 'vitest';
import { Canvas } from '../tools/png.mjs';
import { cropFramesWithPivot } from '../tools/items.mjs';

it('cropFramesWithPivot crops every frame to their union, with one pivot', () => {
  const a = new Canvas(8, 8), b = new Canvas(8, 8);
  a.set(1, 1, [1, 2, 3, 255]);
  b.set(5, 6, [4, 5, 6, 255]);
  const { outs, anchors } = cropFramesWithPivot([a, b], { x: 3, y: 7 });
  expect(outs.map((o) => [o.w, o.h])).toEqual([[5, 7], [5, 7]]);
  expect(outs[0].get(0, 0)).toEqual([1, 2, 3, 255]);
  expect(outs[1].get(4, 5)).toEqual([4, 5, 6, 255]);
  expect(anchors.get(2, 6)[3]).toBe(255);
  expect([anchors.w, anchors.h]).toEqual([5, 7]);
});
