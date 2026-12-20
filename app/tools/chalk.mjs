// The chalk pixel font for the progress board, and the board layout for review renders.
// chalkPlan mirrors src/lib/companion/chalk.ts (tests/chalk.test.ts checks they agree).
import { Canvas } from './png.mjs';

const WHITE = [255, 255, 255, 255];
/** 4×6 digits and signs, a 5×6 hourglass. '#' = chalk. */
const GLYPHS = {
  0: ['.##.', '#..#', '#..#', '#..#', '#..#', '.##.'],
  1: ['.#..', '##..', '.#..', '.#..', '.#..', '###.'],
  2: ['.##.', '#..#', '..#.', '.#..', '#...', '####'],
  3: ['###.', '...#', '.##.', '...#', '...#', '###.'],
  4: ['#..#', '#..#', '#..#', '####', '...#', '...#'],
  5: ['####', '#...', '###.', '...#', '...#', '###.'],
  6: ['.##.', '#...', '###.', '#..#', '#..#', '.##.'],
  7: ['####', '...#', '..#.', '.#..', '.#..', '.#..'],
  8: ['.##.', '#..#', '.##.', '#..#', '#..#', '.##.'],
  9: ['.##.', '#..#', '#..#', '.###', '...#', '.##.'],
  '/': ['...#', '..#.', '..#.', '.#..', '.#..', '#...'],
  '%': ['##.#', '##.#', '..#.', '.#..', '#.##', '#.##'],
  // the exam icon: an hourglass reads better than a clock face at 6 px
  hourglass: ['#####', '.#.#.', '..#..', '..#..', '.#.#.', '#####'],
  // 摸鱼 (Moyu's name), written on the board when no topic is loaded: 11 px, loose like handwriting
  // (the user preferred this first draft over a tidier 13 px one: more charm, still reads)
  mo: [
    '.#...#...#.',
    '###.#######',
    '.#...#...#.',
    '.#..#####..',
    '.##.#...#..',
    '##..#####..',
    '.#..#...#..',
    '.#..#####..',
    '.#.#######.',
    '.#...#.#...',
    '##.##...##.',
  ],
  yu: [
    '...#.....',
    '..####...',
    '.#..#....',
    '.#######.',
    '.#..#..#.',
    '.#######.',
    '.#..#..#.',
    '.#######.',
    '.........',
    '#########',
    '.........',
  ],
};
const H = 6;

/**
 * One strip of white glyphs, 1 px apart, top-aligned. `h` = the text height (6); taller glyphs (摸鱼) carry their own h.
 * @returns {{ canvas: Canvas, h: number, glyphs: Record<string, { x: number, w: number, h?: number }> }}
 */
export function drawChalkFont() {
  const entries = Object.entries(GLYPHS);
  const w = entries.reduce((s, [, rows]) => s + rows[0].length + 1, -1);
  const canvas = new Canvas(w, Math.max(...entries.map(([, rows]) => rows.length)));
  /** @type {Record<string, { x: number, w: number, h?: number }>} */
  const glyphs = {};
  let x = 0;
  for (const [key, rows] of entries) {
    rows.forEach((row, y) => [...row].forEach((b, i) => b === '#' && canvas.set(x + i, y, WHITE)));
    glyphs[key] = { x, w: rows[0].length, ...(rows.length !== H ? { h: rows.length } : {}) };
    x += rows[0].length + 1;
  }
  return { canvas, h: H, glyphs };
}

// ---- layout (mirror of chalk.ts) ----
/** @typedef {{ kind: 'cycle', answered: number, total: number } | { kind: 'exam', pct: number } | null} BoardContent */
/** @typedef {{ x: number, y: number, w: number, h: number }} BoardArea */
/** @typedef {{ h: number, glyphs: Record<string, { x: number, w: number, h?: number }> }} Font */

const GAP = 1, BAR_GAP = 3, NAME_GAP = 2;
/** Px after a glyph: the exam icon stands clear of the number. @param {string} key */
const gapAfter = (key) => (key === 'hourglass' ? 3 : GAP);
const whole = (/** @type {number} */ n) => Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
/** A count as written on the board: at most 99 (cycles are 10–40), so bad data can't run off it. */
const drawn = (/** @type {number} */ n) => Math.min(99, whole(n));
const pctOf = (/** @type {number} */ pct) => Math.min(100, whole(pct));

/** @param {BoardContent} c @returns {string[]} */
export function boardText(c) {
  if (!c) return ['mo', 'yu'];
  if (c.kind === 'exam') return ['hourglass', ...String(pctOf(c.pct)), '%'];
  return [...`${drawn(c.answered)}/${drawn(c.total)}`];
}

/** @param {NonNullable<BoardContent>} c */
function fraction(c) {
  if (c.kind === 'exam') return pctOf(c.pct) / 100;
  const total = whole(c.total);
  return total > 0 ? Math.min(1, whole(c.answered) / total) : 0;
}

/** @param {BoardContent} c @param {BoardArea} area @param {Font} font */
export function chalkPlan(c, area, font) {
  const keys = boardText(c);
  const gap = (/** @type {string} */ k) => (c ? gapAfter(k) : NAME_GAP);
  const width = keys.reduce((s, k, i) => s + font.glyphs[k].w + (i < keys.length - 1 ? gap(k) : 0), 0);
  let x = area.x + Math.floor((area.w - width) / 2);
  const y = c ? area.y : area.y + Math.floor((area.h - (font.glyphs[keys[0]].h ?? font.h)) / 2);
  const glyphs = keys.map((key) => {
    const g = { key, x, y };
    x += font.glyphs[key].w + gap(key);
    return g;
  });
  if (!c) return { glyphs, bar: null };
  return { glyphs, bar: { x: area.x, y: area.y + font.h + BAR_GAP, w: area.w, fill: Math.round((area.w - 2) * fraction(c)) } };
}

/**
 * Writes a plan on a scene canvas in the board's chalk (review renders only; the app uses Pixi).
 * @param {Canvas} scene @param {ReturnType<typeof chalkPlan>} plan @param {{ canvas: Canvas, glyphs: Record<string, { x: number, w: number, h?: number }>, h: number }} font
 * @param {number[]} ink @param {number[]} dim
 */
export function drawChalk(scene, plan, font, ink, dim) {
  for (const g of plan.glyphs) {
    const { x: gx, w, h = font.h } = font.glyphs[g.key];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (font.canvas.get(gx + x, y)[3]) scene.set(g.x + x, g.y + y, ink);
  }
  const b = plan.bar;
  if (!b) return;
  for (let x = b.x; x < b.x + b.w; x++) { scene.set(x, b.y, dim); scene.set(x, b.y + 3, dim); }
  for (let y = b.y; y <= b.y + 3; y++) { scene.set(b.x, y, dim); scene.set(b.x + b.w - 1, y, dim); }
  for (let x = 0; x < b.fill; x++) for (let y = 1; y <= 2; y++) scene.set(b.x + 1 + x, b.y + y, ink);
}
