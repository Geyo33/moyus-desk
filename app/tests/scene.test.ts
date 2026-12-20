import { describe, expect, test } from 'vitest';
import { CHAR_X, SCENE_H, SCENE_W, charFrameCss, exceededDragThreshold, pickStep, sizeSteps, windowLayout } from '../src/lib/companion/scene';

describe('sizeSteps', () => {
  const phys = (dpr: number) => sizeSteps(dpr).map((s) => s.phys);

  test('steps at common scalings', () => {
    expect(phys(1)).toEqual([2, 3]);
    expect(phys(1.25)).toEqual([2, 3, 4]);
    expect(phys(1.5)).toEqual([2, 3, 4, 5]);
    expect(phys(2)).toEqual([3, 4, 5, 6, 7]);
  });

  test('every offered step leaves room for the question bubble', () => {
    for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 3])
      for (const s of sizeSteps(dpr)) {
        expect((s.cssW * CHAR_X) / SCENE_W).toBeGreaterThanOrEqual(160); // free left side
        expect(s.cssH).toBeGreaterThanOrEqual(135);
      }
  });

  test('step sizes in css px', () => {
    const s = sizeSteps(1.25)[0];
    expect(s.phys).toBe(2);
    expect(s.cssW).toBeCloseTo(307.2, 9);
    expect(s.cssH).toBeCloseTo(172.8, 9);
  });

  test('no step in range still gives one', () => {
    expect(sizeSteps(0.25)).toEqual([{ phys: 1, cssW: 768, cssH: 432 }]);
    expect(sizeSteps(8).length).toBe(1);
  });
});

describe('pickStep', () => {
  test('default size 2: phys 2 at 100 % and at 125 % (tie → smaller)', () => {
    expect(pickStep(2, 1).phys).toBe(2);
    expect(pickStep(2, 1.25).phys).toBe(2);
  });

  test('a size picked at 125 % maps to the nearest step at 150 %', () => {
    expect(pickStep(3 / 1.25, 1.5).phys).toBe(4); // 2.4 → 4/1.5 = 2.67 beats 3/1.5 = 2
  });

  test('always whole physical px per sprite px', () => {
    for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5])
      for (const size of [1, 1.6, 2, 2.4, 3, 9]) {
        const s = pickStep(size, dpr);
        expect(Number.isInteger(s.phys)).toBe(true);
        expect(s.cssW * dpr).toBeCloseTo(SCENE_W * s.phys, 6);
      }
  });
});

describe('charFrameCss', () => {
  test("Moyu's 64×64 frame in CSS px, from the card's top-left", () => {
    expect(charFrameCss(1.6, 8)).toEqual({ left: 8 + CHAR_X * 1.6, top: 8 + (SCENE_H - 64) * 1.6 });
  });
});

describe('windowLayout', () => {
  test('size 2 at 100 % is the scene plus the card margin', () => {
    expect(windowLayout(2, 1)).toEqual({ physW: 400, physH: 232, marginCss: 8 });
  });

  test('the canvas starts on a whole physical pixel at 125 %', () => {
    const l = windowLayout(2, 1.25);
    expect(l).toEqual({ physW: 404, physH: 236, marginCss: 8 });
    expect(Number.isInteger(l.marginCss * 1.25)).toBe(true);
  });

  test('at 150 % the margin is rounded to whole physical px', () => {
    const l = windowLayout(2, 1.5); // 8 css = 12 phys; size 2 → phys 3
    expect(l.physW).toBe(192 * 3 + 2 * 12);
    for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
      expect(Number.isInteger(Math.round(windowLayout(3, dpr).marginCss * dpr * 1e9) / 1e9)).toBe(true);
    }
  });
});

describe('exceededDragThreshold', () => {
  test('3 px is still a click', () => {
    expect(exceededDragThreshold({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(false);
  });

  test('3,3 (4.24 px) is a drag', () => {
    expect(exceededDragThreshold({ x: 0, y: 0 }, { x: 3, y: 3 })).toBe(true);
  });
});
