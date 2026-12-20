// Item placement per slot and the sleeve recolour: pure, no Pixi.
import { expect, test } from 'vitest';
import { dressPlan, hairUnderHat, loopFrame, placeItem, recolour, hexRgb, type ItemInfo, type Part } from '../src/lib/companion/items';
import { CHAR_X, SCENE_H } from '../src/lib/companion/scene';

const frame = { anchors: { head: { x: 33, y: 11 }, body: { x: 35, y: 36 } } };
const spots = { deskDecor: { x: 8, y: 50 }, deskAction: { x: 50, y: 50 } };
const part = (px: number, py: number): Part => ({ image: 'x.png', w: 10, h: 10, pivot: { x: px, y: py } });

test('head, hair and face items hang on the head anchor', () => {
  for (const slot of ['head', 'hair', 'face'] as const) expect(placeItem(part(4, 2), slot, frame, spots), slot).toEqual({ x: 29, y: 9 });
});
test('an outfit hangs on the body anchor', () => expect(placeItem(part(7, 0), 'outfit', frame, spots)).toEqual({ x: 28, y: 36 }));
test('desk items stand on their spot', () => {
  expect(placeItem(part(3, 9), 'deskDecor', frame, spots)).toEqual({ x: 5, y: 41 });
  expect(placeItem(part(3, 9), 'deskAction', frame, spots)).toEqual({ x: 47, y: 41 });
});
test("a background covers the scene from its top-left corner", () =>
  expect(placeItem(part(0, 0), 'background', frame, spots)).toEqual({ x: -CHAR_X, y: -(SCENE_H - 64) }));

test('recolour maps the three shades and leaves other pixels and alpha alone', () => {
  const data = new Uint8ClampedArray([1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 9, 9, 9, 255, 1, 1, 1, 0]);
  const out = recolour(data, [[1, 1, 1], [2, 2, 2], [3, 3, 3]], [[10, 11, 12], [20, 21, 22], [30, 31, 32]]);
  expect([...out]).toEqual([10, 11, 12, 255, 20, 21, 22, 255, 30, 31, 32, 255, 9, 9, 9, 255, 1, 1, 1, 0]);
  expect(out).not.toBe(data);
});
test('hexRgb reads #rrggbb', () => expect(hexRgb('#4f7cd6')).toEqual([0x4f, 0x7c, 0xd6]));

test('dressPlan: every slot; unknown id, wrong slot and missing slot give null', () => {
  const known = { beanie: { ...part(0, 0), slot: 'head' }, test_hair: { ...part(0, 0), slot: 'hair' } } as Record<string, ItemInfo>;
  expect(dressPlan({ head: 'beanie', face: 'ms_perfect', outfit: 'test_hair' }, known)).toEqual({
    head: 'beanie', hair: null, face: null, outfit: null, deskDecor: null, deskAction: null, background: null,
  });
});

test('hairUnderHat: only a worn, known head item without keepsHair flattens hair', () => {
  const info = (slot: ItemInfo['slot'], extra: Partial<ItemInfo> = {}): ItemInfo => ({ ...part(0, 0), slot, ...extra });
  const known: Record<string, ItemInfo> = { beanie: info('head'), headphones: info('head', { keepsHair: true }), bob: info('hair') };
  expect(hairUnderHat({}, known)).toBe(false);
  expect(hairUnderHat({ hair: 'bob' }, known)).toBe(false);
  expect(hairUnderHat({ head: 'beanie', hair: 'bob' }, known)).toBe(true);
  expect(hairUnderHat({ head: 'headphones', hair: 'bob' }, known)).toBe(false);
  expect(hairUnderHat({ head: 'gone' }, known)).toBe(false);
});

test('loopFrame: the frame index at a wall-clock time, wrapping', () => {
  const f = [100, 200, 300];
  for (const t of [0, 99, 600, 600_000_000]) expect(loopFrame(f, t), `t=${t}`).toBe(0);
  for (const t of [100, 299]) expect(loopFrame(f, t), `t=${t}`).toBe(1);
  for (const t of [300, 599]) expect(loopFrame(f, t), `t=${t}`).toBe(2);
  expect(loopFrame([], 1234)).toBe(0);
  expect(loopFrame([500], 1234)).toBe(0);
});
