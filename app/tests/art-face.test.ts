import { describe, expect, it } from 'vitest';
import { Canvas } from '../tools/png.mjs';
import { MOUTH_POS, drawFace, drawSweat, facePixels } from '../tools/face.mjs';
import { C } from '../tools/palette.mjs';
import { headMask } from '../tools/shapes.mjs';

const EYES = ['A', 'B', 'surprised', 'happy', 'blink'] as const;
/** Mouths that keep the ω; 'sad' (failed slump) is the one exception. */
const MOUTHS = ['closed', 'talk', 'open'] as const;
const ALL_MOUTHS = [...MOUTHS, 'sad'] as const;
const key = ([x, y]: number[]) => `${x},${y}`;

type Eye = (typeof EYES)[number];
const face = (eyes: Eye) => ({ eyes, mouth: 'closed' }) as const;
const [A, B, S, H, K] = (['A', 'B', 'surprised', 'happy', 'blink'] as const).map(face);
const NAMES = { outline: C.outline, white: C.white, grey1: C.grey1 } as const;
/** Named palette colour at (x, y) after drawFace, or null. */
function at(f: ReturnType<typeof face>, x: number, y: number) {
  const c = new Canvas(64, 64);
  drawFace(c, f);
  const px = c.get(x, y).join();
  return (Object.keys(NAMES) as (keyof typeof NAMES)[]).find((n) => NAMES[n].join() === px) ?? null;
}

describe('face stamps', () => {
  it('eyes A: whites are 7×8 far at (22,20), 8×9 near at (31,20)', () => {
    for (const x of [24, 25, 26]) expect(at(A, x, 20)).toBe('outline'); // far '..ooo..'
    for (const x of [24, 25, 26]) expect(at(A, x, 27)).toBe('outline'); // far bottom
    for (const x of [33, 34, 35, 36]) expect(at(A, x, 28)).toBe('outline'); // near bottom
    expect(at(A, 22, 23)).toBe('outline'); expect(at(A, 28, 23)).toBe('outline');
    expect(at(A, 31, 23)).toBe('outline'); expect(at(A, 38, 23)).toBe('outline');
    expect(at(A, 29, 23)).not.toBe('outline'); expect(at(A, 30, 23)).not.toBe('outline'); // 2 px gap
  });

  it('eyes A: pupils point different ways (4 px rounded, one kept corner each)', () => {
    // far pupil at (23,21): kept top-right (26,21), dropped bottom corners
    expect(at(A, 26, 21)).toBe('outline');
    expect(at(A, 24, 22)).toBe('outline'); expect(at(A, 25, 23)).toBe('outline');
    expect(at(A, 23, 24)).toBe('white'); expect(at(A, 26, 24)).toBe('white');
    // near pupil at (34,24): kept bottom-left (34,27), dropped top corners
    expect(at(A, 34, 27)).toBe('outline');
    expect(at(A, 35, 25)).toBe('outline'); expect(at(A, 36, 26)).toBe('outline');
    expect(at(A, 34, 24)).toBe('white'); expect(at(A, 37, 24)).toBe('white');
    // not mirrored: far eye bottom-right and near eye top-left stay white
    expect(at(A, 27, 25)).toBe('white'); expect(at(A, 32, 22)).toBe('white');
  });

  it('B: lid row 3 on both eyes, pupils below the lid', () => {
    for (const x of [23, 27, 32, 37]) expect(at(B, x, 23)).toBe('outline');
    expect(at(B, 24, 21)).toBe('grey1'); expect(at(B, 34, 22)).toBe('grey1');
    expect(at(B, 26, 22)).toBe('outline'); // far pupil kept top-right corner, over the lid
    expect(at(B, 33, 26)).toBe('outline'); // near pupil kept bottom-left corner
    expect(at(B, 36, 26)).toBe('white'); // near pupil dropped bottom-right corner
    for (const x of [23, 24, 25, 26, 27, 32, 33, 34, 35, 36, 37])
      for (const y of [21, 22]) expect(at(B, x, y), `${x},${y}`).not.toBe('white');
  });

  it('B with look: pupils where asked, lids over the white (drowsy squint)', () => {
    const c = new Canvas(64, 64);
    drawFace(c, { eyes: 'B', mouth: 'closed', look: [[0, 3], [3, 4]] });
    expect(c.get(23, 24)).toEqual(C.outline); // far pupil, low and outwards
    expect(c.get(35, 25)).toEqual(C.outline); // near pupil, low and outwards
    expect(c.get(25, 23)).toEqual(C.outline); // lid line
    expect(c.get(25, 22)).toEqual(C.grey1); // lid
    expect(c.get(26, 25)).toEqual(C.white); // the default B far pupil spot is free
  });

  it('surprised: taller whites one row up, 1 px pupils', () => {
    expect(at(S, 24, 19)).toBe('outline'); expect(at(S, 33, 19)).toBe('outline');
    expect(at(S, 25, 23)).toBe('outline'); expect(at(S, 35, 23)).toBe('outline');
    for (const [x, y] of [[24, 23], [26, 23], [25, 22], [25, 24], [34, 23], [36, 23]]) expect(at(S, x, y)).toBe('white');
  });

  it('happy and blink lines', () => {
    for (let x = 23; x <= 27; x++) expect(at(H, x, 24)).toBe('outline');
    for (let x = 32; x <= 37; x++) expect(at(H, x, 25)).toBe('outline');
    expect(at(H, 22, 25)).toBe('outline'); expect(at(H, 28, 25)).toBe('outline');
    expect(at(H, 31, 26)).toBe('outline'); expect(at(H, 38, 26)).toBe('outline');
    for (let x = 23; x <= 27; x++) expect(at(K, x, 25)).toBe('outline');
    for (let x = 32; x <= 37; x++) expect(at(K, x, 26)).toBe('outline');
  });

  it('every face keeps the ω top line', () => {
    for (const mouth of MOUTHS) {
      const px = facePixels({ eyes: 'A', mouth });
      const at = (x: number, y: number) => px.some(([a, b]) => a === x && b === y);
      for (const x of [27, 30, 33]) expect(at(x, 31), `${mouth} ${x}`).toBe(true);
      for (const x of [28, 29]) expect(at(x, 31), `${mouth} ${x}`).toBe(false);
    }
  });

  it('every stamp stays inside the head', () => {
    const head = headMask();
    for (const eyes of EYES)
      for (const mouth of ALL_MOUTHS)
        for (const [x, y] of facePixels({ eyes, mouth }))
          expect(head.has(x, y) && !head.isEdge(x, y), `${eyes}/${mouth} ${x},${y}`).toBe(true);
  });

  it('face sits left of the head centre', () => {
    const px = facePixels({ eyes: 'A', mouth: 'closed' });
    expect(px.reduce((s, [x]) => s + x, 0) / px.length).toBeLessThan(33);
  });

  it('sweat drop: outlined 5×5, inside the head and off its outline', () => {
    const c = new Canvas(64, 64);
    drawSweat(c, 0, 0);
    const head = headMask(0, 0);
    const px: number[][] = [];
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (c.get(x, y)[3]) px.push([x, y]);
    expect(px).toHaveLength(17);
    for (const [x, y] of px) {
      expect(head.has(x, y), `${x},${y}`).toBe(true);
      expect(head.isEdge(x, y), `${x},${y}`).toBe(false);
    }
    expect(c.get(42, 19)).toEqual(C.white); // glint
    expect(c.get(42, 17)).toEqual(C.outline); // tip
    expect(c.get(41, 20)).toEqual(C.teal);
  });

  it('look moves the pupils and keeps the whites closed', () => {
    const O = C.outline;
    const looks: [[number, number], [number, number]][] = [[[0, 3], [1, 4]], [[2, 3], [3, 4]], [[2, 4], [3, 5]]];
    for (const look of looks) {
      const c = new Canvas(64, 64);
      drawFace(c, { eyes: 'A', mouth: 'closed', look });
      // pupil centres = whites top-left (far 22,20 / near 31,20) + look + (1,1)
      expect(c.get(22 + look[0][0] + 1, 20 + look[0][1] + 1)).toEqual(O);
      expect(c.get(31 + look[1][0] + 1, 20 + look[1][1] + 1)).toEqual(O);
      for (const [x, y] of [[25, 20], [25, 27], [35, 20], [35, 28]]) expect(c.get(x, y), `${x},${y}`).toEqual(O);
    }
    // the default far pupil spot is white when looking elsewhere
    const c = new Canvas(64, 64);
    drawFace(c, { eyes: 'A', mouth: 'closed', look: [[0, 3], [1, 4]] });
    expect(c.get(25, 22)).toEqual(C.white);
  });

  it('small pupils are 1 px each', () => {
    const c = new Canvas(64, 64);
    drawFace(c, { eyes: 'A', mouth: 'closed', look: [[2, 4], [3, 5]], small: true });
    const O = C.outline.join();
    const inner = (x0: number, y0: number, w: number, h: number) => {
      let n = 0;
      for (let y = y0 + 2; y < y0 + h - 2; y++) for (let x = x0 + 2; x < x0 + w - 2; x++) if (c.get(x, y).join() === O) n++;
      return n;
    };
    expect(inner(22, 20, 7, 8)).toBe(1);
    expect(inner(31, 20, 8, 9)).toBe(1);
    expect(c.get(25, 25).join()).toBe(O);
  });

  it('sad mouth replaces the ω with a frown', () => {
    const c = new Canvas(64, 64);
    drawFace(c, { eyes: 'B', mouth: 'sad' });
    const [mx, my] = MOUTH_POS;
    for (const x of [mx + 2, mx + 3, mx + 4]) expect(c.get(x, my)[3], `top ${x}`).toBe(255);
    for (const x of [mx + 1, mx + 5]) expect(c.get(x, my + 1)[3], `bottom ${x}`).toBe(255);
    expect(c.get(mx, my)[3]).toBe(0); // no ω top line
    expect(c.get(mx + 6, my)[3]).toBe(0);
  });

  it('offset moves the whole face', () => {
    const f = { eyes: 'B', mouth: 'talk' } as const;
    const moved = facePixels(f, 2, -1).map(key).sort();
    expect(moved).toEqual(facePixels(f).map(([x, y]) => key([x + 2, y - 1])).sort());
  });
});

describe('confused mouth', () => {
  it('is the closed ω plus one pixel up and inward at each corner', () => {
    const key = (p: number[]) => p.join(',');
    const closed = new Set(facePixels({ eyes: 'blink', mouth: 'closed' }).map(key));
    const confused = new Set(facePixels({ eyes: 'blink', mouth: 'confused' }).map(key));
    const corners = [[MOUTH_POS[0] + 1, MOUTH_POS[1] - 1], [MOUTH_POS[0] + 5, MOUTH_POS[1] - 1]].map(key);
    for (const k of closed) expect(confused.has(k), k).toBe(true);
    for (const k of corners) expect([closed.has(k), confused.has(k)], k).toEqual([false, true]);
    expect(confused.size - closed.size).toBe(2);
  });
});
