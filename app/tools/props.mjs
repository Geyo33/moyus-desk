// Held props and small effects, in screen space (facing left), 64×64 frame.
// Props are drawn into the frames (hands layer, under the near hand); sparkles go on the fx layer.
// Shapes first drawn in the animation mockups, ported here.
import { Canvas, Mask } from './png.mjs';
import { C } from './palette.mjs';
import { DESK_TOP, SPINE_X } from './layout.mjs';

const S = 64;

/**
 * Pencil held in the near hand: dark tip bottom left on the page, eraser top right. `turn` rotates it
 * (degrees, clockwise on screen) about the hand; `centred` holds it by its middle (the twirl).
 * @param {Canvas} c @param {number[]} hand @param {number} [turn] @param {boolean} [centred]
 */
export function drawPencil(c, [hx, hy], turn = 0, centred = false) {
  const rot = (/** @type {number} */ dx, /** @type {number} */ dy) => {
    const a = (turn * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    return [Math.round(hx + dx * co - dy * si), Math.round(hy + dx * si + dy * co)];
  };
  const tip = centred ? rot(-3, 5) : rot(-4, 3), end = centred ? rot(3, -6) : rot(4, -9);
  const len2 = (end[0] - tip[0]) ** 2 + (end[1] - tip[1]) ** 2;
  new Mask(S, S).capsule(tip[0], tip[1], end[0], end[1], 1.3).paint(c, C.outline, (x, y) => {
    const t = ((x - tip[0]) * (end[0] - tip[0]) + (y - tip[1]) * (end[1] - tip[1])) / len2;
    return t > 0.82 ? C.pink : t > 0.72 ? C.grey2 : t < 0.15 ? C.paper2 : C.yellow;
  });
  c.set(tip[0], tip[1], C.outline);
}

/** Rolled diploma held upright, hand round its bottom third, red ribbon. @param {Canvas} c @param {number[]} hand */
export function drawDiploma(c, [hx, hy]) {
  const x0 = hx - 2, x1 = hx + 2, y0 = hy - 13, y1 = hy + 3;
  new Mask(S, S).rect(x0, y0, x1, y1).paint(c, C.outline, (x, y) =>
    y === hy - 6 || y === hy - 5 ? C.red1 : x === x1 - 1 ? C.paper2 : C.paper1,
  );
  // the rolled end
  c.set(x0 + 1, y0, C.paper2); c.set(x0 + 2, y0, C.paper2);
  c.set(x0 + 1, y0 + 1, C.outline); c.set(x0 + 2, y0 + 1, C.paper2);
}

/** A page being turned: 1 lifted on the right, 2 upright at the spine, 3 falling to the left. @param {Canvas} c @param {number} k */
export function drawPage(c, k) {
  const d = DESK_TOP, bx = SPINE_X;
  /** @type {Record<number, number[][]>} */
  const shapes = {
    1: [[bx, d + 1], [bx, d - 1.5], [bx + 7, d - 6], [bx + 9, d - 3]],
    2: [[bx - 2, d], [bx - 2, d - 11], [bx + 2, d - 11], [bx + 2, d]],
    3: [[bx, d + 1], [bx, d - 1.5], [bx - 7, d - 6], [bx - 9, d - 3]],
  };
  if (!shapes[k]) return;
  new Mask(S, S).polygon(shapes[k]).paint(c, C.outline, () => (k === 2 ? C.paper2 : C.paper1));
}

/** Pencil marks on the page: single outline pixels. @param {Canvas} c @param {number[][]} marks */
export function drawMarks(c, marks) {
  for (const [x, y] of marks) c.set(x, y, C.outline);
}

/** Where the envelope stands while waiting: on the left page of the open book, where Moyu glances (the desk end is the decor spot). */
export const ENVELOPE_AT = [16, 41];
/** Envelope propped on the desk, 10×7 with its top-left at `at`: paper, flap V, red seal. @param {Canvas} c @param {number[]} at */
export function drawEnvelope(c, [x, y]) {
  const w = 10, h = 7;
  new Mask(S, S).rect(x, y, x + w - 1, y + h - 1).paint(c, C.outline, (px) => (px === x + w - 2 ? C.paper2 : C.paper1));
  // flap: a V from the top corners towards the middle
  for (let i = 1; i < w / 2; i++) {
    const yy = y + Math.min(i, 3);
    c.set(x + i, yy, C.paper2); c.set(x + w - 1 - i, yy, C.paper2);
  }
  c.set(x + 4, y + 3, C.red1); c.set(x + 5, y + 3, C.red1);
}

/** Impact lines as the near hand hits the desk, on its free right side: a diagonal and a flat one. @param {Canvas} c @param {number[]} hand */
export function drawTapLines(c, [hx, hy]) {
  c.set(hx + 4, hy - 4, C.outline); c.set(hx + 5, hy - 5, C.outline);
  c.set(hx + 5, hy - 2, C.outline); c.set(hx + 6, hy - 2, C.outline);
}

/** Plus-shaped sparkles, yellow arms with a white centre. @param {Canvas} c @param {number[][]} points */
export function drawSparkles(c, points) {
  for (const [x, y] of points) {
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) c.set(x + ox, y + oy, C.yellow);
    c.set(x, y, C.white);
  }
}

/** Question mark (teal) over the head scratch, on the fx layer; x, y = top-left of its 5×6 box. @param {Canvas} c @param {number} x @param {number} y */
export function drawQuestion(c, x, y) {
  ['.ooo.', 'o...o', '...o.', '..o..', '.....', '..o..'].forEach((row, j) =>
    [...row].forEach((ch, i) => { if (ch === 'o') c.set(x + i, y + j, C.teal); }));
}

/** Purr marks: two small pink waves rising to the right of the desk cat, step 0–2. */
const PURR = ['.o.o', 'o.o.'];
/** @param {Canvas} c @param {number} step */
export function drawPurr(c, step) {
  const rise = step % 3;
  for (const [x, y] of [[56, 41 - rise], [58, 37 - rise]])
    PURR.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'o') c.set(x + i, y + j, C.pink); }));
}

/** Sleep z's, small to large as they float up. */
const Z = {
  s: ['ooo', '.o.', 'ooo'],
  m: ['oooo', '..o.', '.o..', 'oooo'],
  l: ['ooooo', '...o.', '..o..', '.o...', 'ooooo'],
};
/** One z glyph (navy) with its top-left at (x, y). @param {Canvas} c @param {number} x @param {number} y @param {'s' | 'm' | 'l'} size */
export function drawZ(c, x, y, size) {
  Z[size].forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'o') c.set(x + i, y + j, C.navy1); }));
}
