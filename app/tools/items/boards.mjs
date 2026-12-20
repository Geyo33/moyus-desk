// Progress chalkboards: a board on legs at the bottom left of the scene, one per
// room in its own style, and a plain one for no room. Each is drawn on a scene-sized canvas (pivot 0,0,
// like the rooms) and says where the chalk goes (`area`, scene px) and in which colours.
// The app writes the count there (src/lib/companion/chalk.ts); keep the area clear of doodles.
import { Canvas, Mask } from '../png.mjs';
import { C, PALETTE } from '../palette.mjs';
import { SCENE_H, SCENE_W } from '../layout.mjs';

/** Rooms' floor line (first floor row); the boards' feet stand a little below it. */
export const FLOOR = SCENE_H - 10;
const M = () => new Mask(SCENE_W, SCENE_H);
/** Palette colour → #rrggbb. @param {string} name */
const hex = (name) => '#' + /** @type {string[]} */ (PALETTE.find(([n]) => n === name))[1];

/** Chalk text block height: 6 px glyphs, 3 px gap, 4 px bar. */
const TEXT_H = 13;

/** @typedef {{ x: number, y: number, w: number, h: number }} Area */
/** @typedef {{ canvas: Canvas, area: Area, chalk: { ink: string, dim: string } }} Board */

/** @param {Canvas} c @param {number[][]} pts @param {number[]} col */
function line(c, pts, col) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) || 1;
    for (let k = 0; k <= n; k++) c.set(Math.round(ax + ((bx - ax) * k) / n), Math.round(ay + ((by - ay) * k) / n), col);
  }
}
/**
 * A leg 2 px wide with a darker edge on its right.
 * @param {Canvas} c @param {number} ax @param {number} ay @param {number} bx @param {number} by @param {number[]} wood @param {number[]} dark
 */
function leg(c, ax, ay, bx, by, wood, dark) {
  line(c, [[ax, ay], [bx, by]], wood);
  line(c, [[ax + 1, ay], [bx + 1, by]], dark);
}

/**
 * The board itself: frame (outline, wood, light top-left edge), green face. Returns the face's inner box.
 * @param {Canvas} c @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 * @param {{ wood: number[], light: number[], dark: number[], t?: number }} f frame colours, thickness
 */
function boardFace(c, x0, y0, x1, y1, { wood, light, dark, t = 2 }) {
  M().rect(x0, y0, x1, y1).paint(c, C.outline, (x, y) => (x === x0 + 1 || y === y0 + 1 ? light : y === y1 - 1 || x === x1 - 1 ? dark : wood));
  const f = { x0: x0 + t + 1, y0: y0 + t + 1, x1: x1 - t - 1, y1: y1 - t - 1 };
  M().rect(f.x0 - 1, f.y0 - 1, f.x1 + 1, f.y1 + 1).forEach((x, y) => c.set(x, y, C.outline)); // inner edge
  M().rect(f.x0, f.y0, f.x1, f.y1).forEach((x, y) => c.set(x, y, C.board));
  return f;
}
/** The writing area: the face minus a margin, text block centred vertically. @param {{ x0: number, y0: number, x1: number, y1: number }} f @returns {Area} */
function areaIn(f, margin = 3) {
  const h = f.y1 - f.y0 + 1;
  return { x: f.x0 + margin, y: f.y0 + Math.floor((h - TEXT_H) / 2), w: f.x1 - f.x0 + 1 - 2 * margin, h: TEXT_H };
}
const CHALK = { ink: hex('paper1'), dim: hex('chalkDim') };

/** Worn room: a rickety easel, one leg splinted with tape, a chipped corner, chalk dust, a stub in the tray. @returns {Board} */
export function drawBoardWorn() {
  const c = new Canvas(SCENE_W, SCENE_H);
  leg(c, 32, 46, 34, FLOOR + 1, C.wood4, C.outline); // back leg
  const f = boardFace(c, 10, 50, 56, 80, { wood: C.wood2, light: C.wood1, dark: C.wood3 });
  leg(c, 16, 80, 11, FLOOR + 2, C.wood2, C.wood3);
  leg(c, 50, 80, 55, FLOOR + 2, C.wood2, C.wood3);
  M().rect(52, 88, 55, 90).paint(c, C.grey3, () => C.paper2); // tape splint
  for (const [x, y] of [[10, 50], [11, 50], [10, 51], [12, 50]]) c.set(x, y, C.grey2); // chipped corner (wall colour)
  M().rect(11, 81, 55, 82).paint(c, C.outline, () => C.wood3); // tray
  M().rect(40, 80, 43, 80).forEach((x, y) => c.set(x, y, C.white)); // chalk stub
  for (const [x, y] of [[f.x0 + 1, f.y1 - 1], [f.x0 + 2, f.y1 - 1], [f.x0 + 3, f.y1], [f.x1 - 2, f.y0 + 1]]) c.set(x, y, C.chalkDim); // dust
  return { canvas: c, area: areaIn(f), chalk: CHALK };
}

/** Cozy room: a light-wood A-frame with a crossbar, chalk doodles in the corners. @returns {Board} */
export function drawBoardCozy() {
  const c = new Canvas(SCENE_W, SCENE_H);
  leg(c, 16, 52, 12, FLOOR + 2, C.wood1, C.wood2);
  leg(c, 50, 52, 54, FLOOR + 2, C.wood1, C.wood2);
  M().rect(18, 45, 48, 47).paint(c, C.outline, () => C.wood1); // top handle
  const f = boardFace(c, 13, 48, 53, 80, { wood: C.wood1, light: C.paper2, dark: C.wood2 });
  M().rect(14, 90, 52, 91).paint(c, C.outline, () => C.wood1); // crossbar
  // doodles: a heart (pink) and a star (yellow) in the bottom corners
  for (const [x, y] of [[0, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [1, 3]]) c.set(f.x0 + 2 + x, f.y1 - 4 + y, C.pink);
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [0, 2], [2, 2]]) c.set(f.x1 - 4 + x, f.y1 - 3 + y, C.yellow);
  return { canvas: c, area: areaIn(f), chalk: CHALK };
}

/** Library: an old school board on a wheeled frame, brass corners, faded notes. @returns {Board} */
export function drawBoardLibrary() {
  const c = new Canvas(SCENE_W, SCENE_H);
  for (const x of [12, 54]) M().rect(x, 78, x + 1, FLOOR).forEach((px, py) => c.set(px, py, px === x ? C.wood2 : C.wood3)); // posts
  M().rect(8, FLOOR, 59, FLOOR + 1).paint(c, C.outline, () => C.wood2); // base
  for (const x of [9, 56]) M().rect(x, FLOOR + 2, x + 2, FLOOR + 3).paint(c, C.outline, () => C.grey3); // wheels
  const f = boardFace(c, 6, 46, 61, 80, { wood: C.wood2, light: C.wood1, dark: C.wood3, t: 2 });
  for (const [x, y] of [[7, 47], [60, 47], [7, 79], [60, 79]]) c.set(x, y, C.gold); // brass corners
  for (const [x0, x1, y] of [[f.x0 + 2, f.x0 + 14, f.y1 - 4], [f.x0 + 2, f.x0 + 9, f.y1 - 2]]) M().rect(x0, y, x1, y).forEach((x, yy) => c.set(x, yy, C.chalkDim)); // faded notes
  return { canvas: c, area: areaIn(f), chalk: CHALK };
}

/** No room: as simple as it gets, a slate with a thin outline on two straight legs. @returns {Board} */
export function drawBoardPlain() {
  const c = new Canvas(SCENE_W, SCENE_H);
  for (const x of [18, 48]) M().rect(x, 79, x, FLOOR + 2).forEach((px, py) => c.set(px, py, C.outline));
  M().rect(12, 56, 54, 79).paint(c, C.outline, () => C.board);
  const f = { x0: 13, y0: 57, x1: 53, y1: 78 };
  return { canvas: c, area: areaIn(f), chalk: CHALK };
}
