// Review image for an art batch: each look (a set of worn items) on a fixed set of telling frames,
// on a light and a dark row. With --scene, cells are the whole 192×108 scene (for rooms).
// Usage: node tools/look.mjs <look>... [--out file.png] [--scale 4] [--scene] [--tag <tag>] [--board 12/20|40%|-] [--bubble]
//   --tag: every frame of one tag as the columns, instead of the review frames.
//   --board (scene only): what the progress board says (default 12/20; 40% = exam; - = clean); --bubble: bubble stand-in.
//   <look> = comma-separated item ids, or "-" for bare Moyu.
import os from 'node:os';
import path from 'node:path';
import { Canvas } from './png.mjs';
import { blitScaled, composer, loadSprites } from './compose.mjs';
import { CHAR_X, SCENE_H, SCENE_W } from './layout.mjs';
import { chalkPlan, drawChalk, drawChalkFont } from './chalk.mjs';
import { hexToRgba } from './palette.mjs';
import { fileURLToPath } from 'node:url';

const SPRITES = fileURLToPath(new URL('../static/sprites/', import.meta.url));

/** Tag + offset into the tag: neutral, raised hand, page turn, writing, exam, passed, failed, dozing, drowsy, waiting, boop. */
export const REVIEW_FRAMES = [
  ['idle', 0], ['raise_hand_hold', 0], ['study_page', 1], ['noted', 3], ['exam', 5], ['passed', 1],
  ['failed', 4], ['doze', 0], ['drowsy', 3], ['waiting', 4], ['boop', 2],
];
/** @param {{ from: number, to: number }} t */
const range = (t) => Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i);
/** @param {string} m @returns {never} */
const fail = (m) => { throw new Error(m); };
const BGS = [[236, 233, 245, 255], [40, 44, 60, 255]];

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const file = opt('--out') ?? path.join(os.tmpdir(), 'moyus-desk-look.png');
const K = Number(opt('--scale') ?? 4);
const only = opt('--tag');
const boardArg = opt('--board') ?? '12/20';
const scene = args.includes('--scene');
const bubble = args.includes('--bubble');
const looks = args.filter((a) => a !== '--scene' && a !== '--bubble').map((a) => (a === '-' ? [] : a.split(',').filter(Boolean)));

/** --board: "12/20" (cycle), "40%" (exam), "-" (clean board). @returns {import('./chalk.mjs').BoardContent} */
function boardContent() {
  if (boardArg === '-') return null;
  if (boardArg.endsWith('%')) return { kind: 'exam', pct: Number(boardArg.slice(0, -1)) };
  const [a, t] = boardArg.split('/').map(Number);
  return { kind: 'cycle', answered: a, total: t };
}
const font = drawChalkFont();
/** The progress board and its chalk, as the app draws them. @param {Canvas} cell @param {any} b */
function drawBoard(cell, b) {
  cell.draw(Canvas.load(path.join(SPRITES, b.image)));
  drawChalk(cell, chalkPlan(boardContent(), b.area, font), font, hexToRgba(b.chalk.ink.slice(1)), hexToRgba(b.chalk.dim.slice(1)));
}
/** A stand-in for the question bubble (white block, top left) to check what it covers. @param {Canvas} cell */
function drawBubble(cell) {
  for (let y = 3; y <= 43; y++) for (let x = 3; x <= 80; x++) cell.set(x, y, [255, 255, 255, 255]);
}
if (!looks.length) throw new Error('usage: node tools/look.mjs <look>... (comma-separated ids, "-" = bare)');

const s = loadSprites();
const unknown = looks.flat().filter((id) => !s.items[id]);
if (unknown.length) {
  console.error(`no item ${unknown.join(', ')} (ids are in static/sprites/items.json)`);
  process.exit(1);
}
const compose = composer(s);
const frames = only ? range(s.json.tags[only] ?? fail(`no tag ${only}`)) : REVIEW_FRAMES.map(([tag, n]) => {
  const t = s.json.tags[tag];
  if (!t) throw new Error(`no tag ${tag}`);
  return Math.min(t.from + Number(n), t.to);
});
const CW = scene ? SCENE_W : 64, CH = scene ? SCENE_H : 64;
const out = new Canvas(frames.length * CW * K, looks.length * BGS.length * CH * K);
looks.forEach((worn, li) => BGS.forEach((bg, bi) => frames.forEach((fi, col) => {
  let cell;
  if (scene) {
    cell = new Canvas(SCENE_W, SCENE_H);
    for (let k = 0; k < SCENE_W * SCENE_H; k++) cell.data.set(bg, k * 4);
    const room = worn.find((id) => s.items[id].slot === 'background');
    if (room) cell.draw(s.img[s.items[room].image]);
    drawBoard(cell, room ? s.items[room].board : s.json.board);
    if (bubble) drawBubble(cell);
    cell.draw(compose(fi, worn.filter((id) => id !== room), null), CHAR_X, SCENE_H - 64);
  } else {
    cell = compose(fi, bi === 0 ? worn : worn.filter((id) => s.items[id].slot !== 'background'), bg);
  }
  blitScaled(out, cell, col * CW * K, (li * BGS.length + bi) * CH * K, K);
})));
out.save(file);
console.log('look', out.w, out.h, file);
