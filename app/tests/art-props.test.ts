import { describe, expect, it } from 'vitest';
import { Canvas } from '../tools/png.mjs';
import { C, PALETTE } from '../tools/palette.mjs';
import { drawDiploma, drawEnvelope, drawMarks, drawPage, drawPencil, drawSparkles, drawTapLines, drawZ, ENVELOPE_AT } from '../tools/props.mjs';

const allowed = new Set(PALETTE.map(([, h]) => h));
const hex = (c: number[]) => c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
function pixels(c: Canvas) {
  const out: { x: number; y: number; c: number[] }[] = [];
  for (let y = 0; y < c.h; y++)
    for (let x = 0; x < c.w; x++) {
      const p = c.get(x, y);
      if (p[3]) out.push({ x, y, c: p });
    }
  return out;
}

describe('props', () => {
  const cases: [string, (c: Canvas) => void][] = [
    ['pencil', (c) => drawPencil(c, [32, 45])],
    ['diploma', (c) => drawDiploma(c, [52, 17])],
    ['page 1', (c) => drawPage(c, 1)],
    ['page 2', (c) => drawPage(c, 2)],
    ['page 3', (c) => drawPage(c, 3)],
    ['marks', (c) => drawMarks(c, [[29, 48], [31, 48]])],
    ['sparkles', (c) => drawSparkles(c, [[56, 4]])],
    ['envelope', (c) => drawEnvelope(c, ENVELOPE_AT)],
    ['tap lines', (c) => drawTapLines(c, [44, 49])],
  ];
  for (const [name, draw] of cases)
    it(`${name}: draws something, palette colours only`, () => {
      const c = new Canvas(64, 64);
      draw(c);
      const px = pixels(c);
      expect(px.length).toBeGreaterThan(0);
      for (const p of px) expect(allowed.has(hex(p.c)), `${name} #${hex(p.c)}`).toBe(true);
    });

  it('envelope: 10×7 at its spot, red seal in the middle', () => {
    const c = new Canvas(64, 64);
    drawEnvelope(c, [4, 44]);
    const px = pixels(c);
    expect([Math.min(...px.map((p) => p.x)), Math.max(...px.map((p) => p.x))]).toEqual([4, 13]);
    expect([Math.min(...px.map((p) => p.y)), Math.max(...px.map((p) => p.y))]).toEqual([44, 50]);
    expect(hex(c.get(8, 47))).toBe(hex(C.red1));
    expect(hex(c.get(9, 47))).toBe(hex(C.red1));
  });

  it('tap lines: on the free right side of the hand only', () => {
    const c = new Canvas(64, 64);
    drawTapLines(c, [44, 49]);
    const px = pixels(c);
    expect(px.length).toBeGreaterThan(0);
    for (const p of px) expect(p.x, `${p.x},${p.y}`).toBeGreaterThan(47);
  });

  it('diploma: red ribbon, top inside the frame', () => {
    const c = new Canvas(64, 64);
    drawDiploma(c, [52, 16]);
    const px = pixels(c);
    expect(px.some((p) => hex(p.c) === hex(C.red1))).toBe(true);
    expect(Math.min(...px.map((p) => p.y))).toBeGreaterThanOrEqual(0);
  });

  it('pencil: dark tip at the bottom left, pink eraser at the top right', () => {
    const c = new Canvas(64, 64);
    drawPencil(c, [32, 45]);
    expect(c.get(28, 48)).toEqual(C.outline);
    const pink = pixels(c).filter((p) => hex(p.c) === hex(C.pink));
    expect(pink.length).toBeGreaterThan(0);
    for (const p of pink) {
      expect(p.x).toBeGreaterThan(33);
      expect(p.y).toBeLessThan(40);
    }
  });

  it('sparkle: white centre, yellow arms', () => {
    const c = new Canvas(64, 64);
    drawSparkles(c, [[56, 4]]);
    expect(c.get(56, 4)).toEqual(C.white);
    for (const [x, y] of [[55, 4], [57, 4], [56, 3], [56, 5]]) expect(c.get(x, y)).toEqual(C.yellow);
  });
});

describe('z glyphs', () => {
  for (const size of ['s', 'm', 'l'] as const)
    it(`${size}: navy only`, () => {
      const c = new Canvas(64, 64);
      drawZ(c, 10, 10, size);
      const px = pixels(c);
      expect(px.length).toBeGreaterThan(0);
      for (const p of px) expect(hex(p.c)).toBe(hex(C.navy1));
    });
  it('l is 5×5 with a full top row', () => {
    const c = new Canvas(64, 64);
    drawZ(c, 10, 10, 'l');
    const px = pixels(c);
    expect(Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x))).toBe(4);
    expect(Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y))).toBe(4);
    expect(px.filter((p) => p.y === 10)).toHaveLength(5);
  });
});

describe('module layout', () => {
  it('props.mjs takes desk constants from layout.mjs, not from shapes.mjs (no import cycle)', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../tools/props.mjs', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '\.\/shapes\.mjs'/);
    const layout = await import('../tools/layout.mjs');
    expect([layout.DESK_TOP, layout.SPINE_X]).toEqual([48, 26]);
  });
});
