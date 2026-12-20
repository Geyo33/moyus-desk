import { describe, expect, it } from 'vitest';
import { HEAD, crownOf, drawArms, drawDesk, drawHead, headMask } from '../tools/shapes.mjs';
import { C } from '../tools/palette.mjs';

const same = (a: number[], b: number[]) => a.join() === b.join();

function rowWidth(m: ReturnType<typeof headMask>, y: number) {
  let n = 0;
  for (let x = 0; x < 64; x++) if (m.has(x, y)) n++;
  return n;
}

describe('shapes', () => {
  it('crown of the neutral head is near (33, 11)', () => {
    const c = crownOf();
    expect(c.x).toBeGreaterThanOrEqual(32);
    expect(c.x).toBeLessThanOrEqual(34);
    expect(c.y).toBe(11);
  });

  it('crown follows the head offset', () => {
    const a = crownOf(), b = crownOf(1, -1);
    expect(b).toEqual({ x: a.x + 1, y: a.y - 1 });
  });

  it('head is slightly square', () => {
    const m = headMask();
    let widest = 0;
    for (let y = 0; y < 64; y++) widest = Math.max(widest, rowWidth(m, y));
    const y = Math.floor(HEAD.cy - 0.7 * HEAD.ry);
    expect(rowWidth(m, y) / widest).toBeGreaterThanOrEqual(0.76);
  });

  it('light comes from the top left', () => {
    const body = drawHead({ head: [0, 0] });
    let hx = -1;
    let right = 0, left = 0;
    for (let y = 0; y < 34; y++)
      for (let x = 0; x < 64; x++) {
        const p = body.get(x, y);
        if (same(p, C.white)) hx = x;
        if (same(p, C.grey2) || same(p, C.grey3)) (x > 33 ? right++ : left++); // shade sits bottom right
      }
    expect(hx).toBeGreaterThanOrEqual(0);
    expect(hx).toBeLessThan(33);
    expect(right).toBeGreaterThan(left);
  });

  it('desk shows its right side', () => {
    const d = drawDesk();
    const side = d.get(60, 55);
    expect(same(side, C.wood3) || same(side, C.wood4)).toBe(true);
    expect(d.get(1, 47)[3]).toBe(0);
  });

  it('far arm is on the left', () => {
    const a = drawArms({ head: [0, 0] });
    expect(a.get(24, 49)[3]).toBe(255);
    expect(a.get(36, 50)[3]).toBe(255);
  });

  it('far hand can reach the cheek; forearm over the jaw, not over the torso', () => {
    const a = drawArms({ head: [0, 1], far: [23, 32], hand: [40, 32] });
    expect(a.get(23, 32)[3]).toBe(255);
    expect(a.get(33, 40)[3]).toBe(0); // torso above the desk stays clear of the far arm
    expect(a.get(24, 49)[3]).toBe(0); // nothing left resting on the desk
  });

  it('pencil sits under the near hand: eraser end shows above it', () => {
    const a = drawArms({ head: [0, 1], hand: [32, 45], prop: 'pencil' });
    let pink = 0;
    for (let y = 0; y < 41; y++) for (let x = 0; x < 64; x++) if (same(a.get(x, y), C.pink)) pink++;
    expect(pink).toBeGreaterThan(0);
    const hand = a.get(32, 45);
    expect(same(hand, C.yellow) || same(hand, C.pink)).toBe(false); // hand on top
  });

  it('page and marks are drawn on the hands layer', () => {
    const a = drawArms({ head: [0, 1], page: 2, hand: [30, 37] });
    let paper = 0;
    for (let y = 36; y < 49; y++) for (let x = 22; x < 30; x++) if (same(a.get(x, y), C.paper2)) paper++;
    expect(paper).toBeGreaterThan(5);
    const m = drawArms({ head: [0, 1], marks: [[29, 48]] });
    expect(same(m.get(29, 48), C.outline)).toBe(true);
  });
});
