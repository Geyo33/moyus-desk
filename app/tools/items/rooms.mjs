// Rooms (background slot): the whole 192×108 scene, pivot 0,0. The left 45 % (x < 86) is where the
// bubble and exercise panel sit, so it stays quiet: only tone-on-tone details there, each within 0.13
// luminance of the wall or floor (a test checks); the strong details are right of x 86. Moyu's frame starts at x 128, y 44 (head from about y 55); the windows sit low enough that the head covers their bottom.
// Drawn with shapes; light from the top left.
import { Canvas, Mask } from '../png.mjs';
import { C } from '../palette.mjs';
import { SCENE_H, SCENE_W } from '../layout.mjs';

const W = SCENE_W, H = SCENE_H;
const FLOOR = H - 10;
const PLAIN = 86;

/** @param {number[]} wall @param {number[]} floor */
function base(wall, floor) {
  const c = new Canvas(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) c.set(x, y, y >= FLOOR ? floor : wall);
  return c;
}
/** @param {Canvas} c @param {number[][]} pts @param {number[]} col */
function poly(c, pts, col) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let k = 0; k <= n; k++) c.set(Math.round(ax + ((bx - ax) * k) / n), Math.round(ay + ((by - ay) * k) / n), col);
  }
}
const M = () => new Mask(W, H);

/** Floor board lines right of the plain area, each row starting at a different x so there is no seam. @param {Canvas} c @param {number[]} col */
function planks(c, col, from = PLAIN) {
  for (let y = FLOOR + 2, r = 0; y < H; y += 3, r++) {
    const start = from + ((r * 13) % 19);
    for (let x = start; x < W; x++) if ((x + r * 11) % 29 !== 0) c.set(x, y, col);
    for (let x = start + 20 + ((r * 7) % 9); x < W; x += 31) c.set(x, y + 1, col); // board ends
  }
}

/**
 * Books standing on a shelf: spines left to right from x0 to x1, standing on y `base` (exclusive).
 * @param {Canvas} c @param {number} x0 @param {number} x1 @param {number} baseY @param {number[][]} cols @param {number} seed @param {number} [maxH]
 */
function books(c, x0, x1, baseY, cols, seed, maxH = 9) {
  let x = x0;
  for (let i = 0; x < x1; i++) {
    const w = 2 + ((i + seed) % 3 === 0 ? 1 : 0), h = maxH - 3 + ((i * 5 + seed * 3) % 4);
    if ((i + seed) % 7 === 5) { x += 2; continue; } // a gap
    for (let dx = 0; dx < w && x + dx < x1; dx++)
      for (let y = baseY - h; y < baseY; y++) c.set(x + dx, y, dx === w - 1 || y === baseY - h ? C.outline : y === baseY - h + 2 ? C.paper2 : cols[(i + seed) % cols.length]);
    x += w;
  }
}

// ---- worn-out student room (Simple): dingy grey wall, cracks, a sagging shelf, a bare bulb, a stained floor ----
export function drawRoomWorn() {
  const c = base(C.grey2, C.wood3);
  // quiet left side: peeling paint and an old radiator, in a lighter grey
  for (const [cx, cy, rx, ry] of [[24, 34, 7, 3], [30, 37, 4, 2.5], [64, 16, 4, 2.5], [12, 60, 3, 4]])
    M().ellipse(cx, cy, rx, ry).forEach((x, y) => { if ((x * 7 + y * 3) % 5) c.set(x, y, C.grey1); });
  // (the radiator sits right of the progress board)
  M().rect(60, 76, 84, 77).rect(60, 92, 84, 93).forEach((x, y) => c.set(x, y, C.grey1));
  for (let x = 61; x <= 83; x += 3) M().rect(x, 78, x + 1, 91).forEach((px, py) => c.set(px, py, C.grey1));
  M().rect(81, 94, 82, FLOOR - 1).forEach((x, y) => c.set(x, y, C.grey1));
  // bare bulb on a cord, above and in front of Moyu
  poly(c, [[150, 0], [150, 13]], C.outline);
  M().rect(149, 14, 151, 15).paint(c, C.outline, () => C.grey3);
  M().ellipse(150.5, 19, 3.2, 3.6).paint(c, C.outline, (x, y) => (x < 150 && y < 19 ? C.white : C.paper1));
  // cracks
  poly(c, [[96, 0], [98, 4], [97, 7], [101, 11], [100, 15], [103, 19]], C.grey3);
  poly(c, [[101, 11], [105, 12], [107, 16]], C.grey3);
  poly(c, [[186, 56], [183, 60], [184, 64], [180, 69]], C.grey3);
  // water stain near the ceiling
  M().ellipse(176, 4, 11, 5).forEach((x, y) => {
    const d = ((x + 0.5 - 176) / 11) ** 2 + ((y + 0.5 - 4) / 5) ** 2;
    if (d > 0.7) c.set(x, y, C.grey3);
  });
  // sagging shelf with brackets, a few books leaning and one fallen
  const sag = (/** @type {number} */ x) => Math.round(2.2 * Math.sin(((x - 94) / 32) * Math.PI));
  for (let x = 94; x <= 126; x++) {
    const y = 40 + sag(x);
    c.set(x, y - 1, C.outline); c.set(x, y, C.wood3); c.set(x, y + 1, C.wood4); c.set(x, y + 2, C.outline);
  }
  for (const bx of [97, 123]) poly(c, [[bx, 41 + sag(bx)], [bx, 46 + sag(bx)], [bx - 1, 46 + sag(bx)]], C.outline);
  books(c, 99, 108, 39 + sag(103), [C.grey3, C.navy1, C.wood2], 1, 8);
  // two leaning books
  poly(c, [[109, 40], [113, 33]], C.outline); poly(c, [[110, 40], [114, 33]], C.wood2); poly(c, [[111, 41], [115, 34]], C.outline);
  M().rect(117, 39, 124, 41).paint(c, C.outline, () => C.red2); // fallen book
  // a torn poster held by one tape strip, one corner curling down
  M().polygon([[160, 24], [180, 22], [181, 44], [165, 46]]).paint(c, C.outline, (x, y) => (y > 38 && x < 170 ? C.grey1 : C.paper2));
  M().polygon([[160, 24], [166, 24], [161, 30]]).paint(c, C.grey3, () => C.grey3);
  M().rect(173, 20, 178, 22).paint(c, C.paper1, () => C.paper1);
  M().ellipse(170, 33, 4, 4).paint(c, C.grey3, () => C.grey1);
  // floor: worn boards and an old stain, right side only
  planks(c, C.wood4, 0);
  M().ellipse(108, 103, 11, 2.6).ellipse(116, 102, 5, 1.6).forEach((x, y) => { if ((x * 3 + y * 5) % 11) c.set(x, y, C.wood4); });
  return c;
}

// ---- cozy bedroom (Nice): warm wall, a window with curtains, string lights, a shelf, a rug ----
export function drawRoomCozy() {
  const c = base(C.paper2, C.wood2);
  // quiet wallpaper (small lighter diamonds) and a skirting board, all along the wall
  for (let y = 4; y < FLOOR - 4; y += 8)
    for (let x = ((y / 8) % 2) * 6 + 3; x < W; x += 12) for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) c.set(x + dx, y + dy, C.paper1);
  M().rect(0, FLOOR - 3, W - 1, FLOOR - 1).forEach((x, y) => c.set(x, y, C.paper1));
  // floor planks and a skirting board, right side only
  planks(c, C.wood3);
  // window above Moyu: day sky with a cloud, cross frame, curtains
  const w = new Canvas(W, H);
  M().rect(140, 6, 178, 40).paint(w, C.outline, (x, y) => (x === 159 || y === 23 ? C.paper1 : y < 12 ? C.white : C.blue));
  M().rect(141, 7, 177, 8).forEach((x, y) => w.set(x, y, C.paper1));
  M().ellipse(150, 16, 5, 2).ellipse(146, 17, 3, 1.6).forEach((x, y) => { if (x !== 159 && y !== 23 && y > 8) w.set(x, y, C.white); });
  M().rect(139, 41, 179, 42).paint(w, C.outline, () => C.paper1); // sill
  for (const [x0, x1, s] of [[134, 143, 1], [175, 184, -1]]) {
    M().polygon(s > 0 ? [[x0, 3], [x1, 3], [x1 - 3, 30], [x1, 44], [x0, 44]] : [[x0, 3], [x1, 3], [x1, 44], [x0, 44], [x0 + 3, 30]])
      .paint(w, C.outline, (x) => ((x - x0) % 3 === 0 ? C.red2 : C.red1));
  }
  M().rect(132, 2, 186, 3).paint(w, C.outline, () => C.wood3); // curtain rod
  c.draw(w, 0, 18);
  // string lights along the top, left to right
  for (let x = 90; x < 132; x++) {
    const y = Math.round(4 + 4 * Math.sin(((x - 90) / 42) * Math.PI));
    c.set(x, y, C.outline);
    if ((x - 90) % 6 === 3) { c.set(x, y + 1, C.yellow); c.set(x, y + 2, C.yellow); c.set(x - 1, y + 1, C.white); }
  }
  // shelf with books and a small potted plant
  M().rect(94, 34, 126, 36).paint(c, C.outline, (x, y) => (y === 35 ? C.wood1 : C.wood2));
  for (const bx of [98, 122]) poly(c, [[bx, 37], [bx, 40]], C.wood3);
  books(c, 96, 114, 34, [C.teal, C.red1, C.yellow, C.navy1, C.green, C.pink], 2, 10);
  M().polygon([[117, 28], [123, 28], [122, 34], [118, 34]]).paint(c, C.outline, () => C.orange);
  M().ellipse(120, 25, 3.5, 3).ellipse(117.5, 23, 2, 2).ellipse(122.5, 23, 2, 2).paint(c, C.outline, (x, y) => (x < 120 && y < 25 ? C.green : C.teal));
  // a framed picture
  M().rect(100, 46, 114, 58).paint(c, C.outline, () => C.wood1);
  M().rect(102, 48, 112, 56).paint(c, C.wood3, (x, y) => (y > 53 ? C.green : y > 51 && (x + y) % 5 < 3 ? C.teal : C.white));
  M().ellipse(109, 50, 1.5, 1.5).forEach((x, y) => c.set(x, y, C.yellow));
  // rug on the floor
  M().ellipse(106, 103, 17, 3.5).paint(c, C.outline, (x, y) => (y === 103 ? C.yellow : (x + y) % 4 === 0 ? C.red2 : C.red1));
  return c;
}

// ---- night library (milestone: 25 exams passed): dark blue, tall shelves, an arched window with the moon ----
export function drawRoomLibrary() {
  const c = base(C.navy2, C.wood4);
  // quiet left side: a second bookcase lost in the shadow, dark tones only
  M().rect(18, 0, 72, FLOOR - 1).forEach((x, y) => c.set(x, y, x < 20 || x > 70 ? C.wood4 : C.outline));
  for (let s = 0; s < 6; s++) {
    const bottom = 4 + s * 16 + 14;
    if (bottom >= FLOOR) break;
    M().rect(20, bottom, 70, bottom + 1).forEach((x, y) => c.set(x, y, C.wood4));
    for (let x = 21, i = 0; x < 69; i++) {
      const w = 2 + ((i + s) % 3 === 0 ? 1 : 0), h = 9 + ((i * 5 + s * 3) % 4);
      if ((i + s) % 6 !== 4) for (let dx = 0; dx < w - 1; dx++) for (let y = bottom - h; y < bottom; y++) c.set(x + dx, y, C.navy1);
      x += w;
    }
  }
  planks(c, C.outline, 0);
  // tall bookcase, floor to ceiling
  M().rect(90, 0, 128, FLOOR - 1).paint(c, C.outline, (x) => (x < 93 || x > 125 ? C.wood3 : C.wood4));
  const cols = [C.red2, C.navy1, C.teal, C.gold, C.wood2, C.green, C.blue];
  for (let s = 0; s < 6; s++) {
    const top = 4 + s * 16, bottom = top + 14;
    if (bottom >= FLOOR) break;
    M().rect(91, bottom, 127, bottom + 1).forEach((x, y) => c.set(x, y, y === bottom ? C.wood2 : C.wood3));
    books(c, 93, 126, bottom, cols, s * 2 + 1, 12);
  }
  // arched window: night sky, moon, stars
  const w = new Canvas(W, H);
  const arch = M().rect(140, 18, 178, 48).ellipse(159, 18, 19.5, 14);
  arch.paint(w, C.wood3, (x, y) => (y > 46 ? C.wood3 : C.navy1));
  for (const [x, y] of [[146, 12], [170, 9], [165, 30], [150, 38], [174, 40], [155, 22]]) w.set(x, y, C.yellow);
  for (const [x, y] of [[146, 11], [146, 13], [145, 12], [147, 12]]) w.set(x, y, C.paper1);
  M().ellipse(167, 20, 5.5, 5.5).forEach((x, y) => w.set(x, y, Math.hypot(x + 0.5 - 169.5, y + 0.5 - 18.5) < 4.6 ? C.navy1 : C.paper1)); // crescent
  M().rect(159, 6, 159, 47).rect(141, 30, 177, 30).forEach((x, y) => { if (arch.has(x, y) && !arch.isEdge(x, y)) w.set(x, y, C.wood3); });
  M().rect(138, 49, 180, 50).paint(w, C.outline, () => C.wood2); // sill
  c.draw(w, 0, 16);
  // a hanging lamp with a warm glow
  poly(c, [[186, 0], [186, 8]], C.outline);
  M().polygon([[181, 9], [191, 9], [189, 14], [183, 14]]).paint(c, C.outline, () => C.gold);
  for (const [x, y] of [[185, 15], [186, 15], [187, 15], [186, 16]]) c.set(x, y, C.yellow);
  return c;
}
