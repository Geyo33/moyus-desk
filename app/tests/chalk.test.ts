// Chalk on the progress board: what is written, where, and the bar.
import { describe, expect, test } from 'vitest';
import { boardLabel, boardText, chalkPlan, type BoardContent, type ChalkFont } from '../src/lib/companion/chalk';
import { chalkPlan as toolsChalkPlan, drawChalkFont } from '../tools/chalk.mjs';

const real = drawChalkFont();
const font: ChalkFont = { image: 'chalk-font.png', h: real.h, glyphs: real.glyphs };
const area = { x: 10, y: 20, w: 40, h: 16 };
const width = (p: ReturnType<typeof chalkPlan>) => {
  const last = p.glyphs.at(-1)!;
  return last.x + font.glyphs[last.key].w - p.glyphs[0].x;
};

describe('boardText', () => {
  test('cycle, exam, nothing', () => {
    expect(boardText({ kind: 'cycle', answered: 12, total: 20 })).toEqual(['1', '2', '/', '2', '0']);
    expect(boardText({ kind: 'exam', pct: 40 })).toEqual(['hourglass', '4', '0', '%']);
    expect(boardText(null)).toEqual(['mo', 'yu']); // 摸鱼 on the clean board
  });
  test('odd numbers are rounded and clamped, never thrown', () => {
    expect(boardText({ kind: 'cycle', answered: 2.6, total: -1 })).toEqual(['3', '/', '0']);
    expect(boardText({ kind: 'exam', pct: 140 })).toEqual(['hourglass', '1', '0', '0', '%']);
    expect(boardText({ kind: 'exam', pct: -5 })).toEqual(['hourglass', '0', '%']);
  });
  test('drawn counts stop at 99, so corrupt data never runs off the board or throws', () => {
    expect(boardText({ kind: 'cycle', answered: 1234, total: 20 })).toEqual(['9', '9', '/', '2', '0']);
    expect(boardText({ kind: 'cycle', answered: 1e21, total: 1e21 })).toEqual(['9', '9', '/', '9', '9']);
    expect(chalkPlan({ kind: 'cycle', answered: 1e21, total: 20 }, area, font).bar!.fill).toBe(38); // the bar still uses the real fraction
    expect(boardLabel({ kind: 'cycle', answered: 120, total: 200 })).toBe('120 of 200 answered'); // the label keeps the real count
  });
});

test('boardLabel for screen readers', () => {
  expect(boardLabel({ kind: 'cycle', answered: 12, total: 20 })).toBe('12 of 20 answered');
  expect(boardLabel({ kind: 'exam', pct: 40 })).toBe('Exam 40 %');
  expect(boardLabel(null)).toBe('');
});

describe('chalkPlan', () => {
  const cycle: BoardContent = { kind: 'cycle', answered: 12, total: 20 };
  test('the row is centred at the top of the area, glyphs 1 px apart', () => {
    const p = chalkPlan(cycle, area, font);
    expect(p.glyphs.map((g) => g.key)).toEqual(['1', '2', '/', '2', '0']);
    expect(width(p)).toBe(24); // five 4-wide glyphs + 4 gaps
    expect(p.glyphs[0]).toEqual({ key: '1', x: 18, y: 20 });
    expect(p.glyphs[1].x).toBe(23);
  });
  test('the exam icon stands 3 px clear of the number (not read as part of it)', () => {
    const p = chalkPlan({ kind: 'exam', pct: 40 }, area, font);
    expect(p.glyphs[1].x - p.glyphs[0].x).toBe(font.glyphs.hourglass.w + 3);
    expect(p.glyphs[2].x - p.glyphs[1].x).toBe(font.glyphs['4'].w + 1);
  });
  test('the bar sits under the text, fill = (w − 2) × fraction', () => {
    expect(chalkPlan(cycle, area, font).bar).toEqual({ x: 10, y: 20 + font.h + 3, w: 40, fill: 23 });
  });
  test('clamps: more answered than total, total 0, pct out of range', () => {
    const fill = (c: BoardContent) => chalkPlan(c, area, font).bar!.fill;
    expect(fill({ kind: 'cycle', answered: 25, total: 20 })).toBe(38);
    expect(fill({ kind: 'cycle', answered: 3, total: 0 })).toBe(0);
    expect(fill({ kind: 'exam', pct: -5 })).toBe(0);
    expect(fill({ kind: 'exam', pct: 140 })).toBe(38);
  });
  test('no topic: 摸鱼 centred in the area, 2 px apart, no bar', () => {
    const p = chalkPlan(null, area, font);
    expect(p.bar).toBeNull();
    expect(p.glyphs.map((g) => g.key)).toEqual(['mo', 'yu']);
    const mo = font.glyphs.mo, yu = font.glyphs.yu;
    expect(mo.h).toBe(11);
    const w = mo.w + 2 + yu.w;
    expect(p.glyphs[0]).toEqual({ key: 'mo', x: area.x + Math.floor((area.w - w) / 2), y: area.y + Math.floor((area.h - 11) / 2) });
    expect(p.glyphs[1].x).toBe(p.glyphs[0].x + mo.w + 2);
  });
  test('the widest texts fit in 30 px with the real font', () => {
    expect(width(chalkPlan({ kind: 'cycle', answered: 40, total: 40 }, area, font))).toBeLessThanOrEqual(30);
    expect(width(chalkPlan({ kind: 'exam', pct: 100 }, area, font))).toBeLessThanOrEqual(30);
  });
  test('tools/chalk.mjs lays out exactly like chalk.ts (review renders match the app)', () => {
    const cases: BoardContent[] = [cycle, { kind: 'cycle', answered: 40, total: 40 }, { kind: 'exam', pct: 7 }, { kind: 'exam', pct: 140 }, null];
    for (const c of cases) expect(toolsChalkPlan(c, area, font)).toEqual(chalkPlan(c, area, font));
  });
});

test('the font has every glyph, white only, all the same height', () => {
  expect(Object.keys(real.glyphs).sort()).toEqual(['%', '/', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'hourglass', 'mo', 'yu'].sort());
  for (let y = 0; y < real.canvas.h; y++)
    for (let x = 0; x < real.canvas.w; x++) {
      const c = real.canvas.get(x, y);
      if (c[3]) expect(c).toEqual([255, 255, 255, 255]);
    }
  expect(real.h).toBe(6); // the text height; 摸鱼 are 11 tall
  expect(real.canvas.h).toBe(11);
  for (const [k, g] of Object.entries(real.glyphs)) expect(g.h ?? real.h, k).toBe(k === 'mo' || k === 'yu' ? 11 : 6);
});
