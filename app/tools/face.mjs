// Face stamps for the companion, in screen space (facing left). Each expression is a pick of
// eyes + mouth; drawFace places them relative to the head, shifted by the pose's head offset.
// Map letters: o outline, w white, r red (mouth inside), k pink (tongue), t teal (sweat), . untouched.
import { Canvas } from './png.mjs';
import { C } from './palette.mjs';

/** @typedef {'A' | 'B' | 'surprised' | 'happy' | 'blink'} Eyes */
/** @typedef {'closed' | 'talk' | 'open' | 'sad' | 'confused'} Mouth 'sad' (failed slump) is the one face without the ω */
/**
 * @typedef {{ eyes: Eyes, mouth: Mouth, look?: [[number, number], [number, number]], small?: boolean }} Face
 * look: top-left of the far / near pupil inside that eye's whites (eyes 'A', default far (1,1), near (3,4);
 * eyes 'B': the pupils go under the lids, for the drowsy squint).
 * small: 1 px pupils at look + (1, 1) (nervous).
 */

/** Top-left of each eye's whites. The far eye (screen left) is 1 px smaller each way: 3/4 view. */
export const EYE_POS = { far: [22, 20], near: [31, 20] };
/** Eye sizes [w, h] for A, B, happy and blink. */
const EYE_SIZE = { far: [7, 8], near: [8, 9] };
export const MOUTH_POS = [27, 31];
/** Top-left of the outlined sweat drop: inside the head, clear of its outline (fx layer, over hats). */
export const SWEAT_POS = [40, 17];

const rep = (/** @type {string} */ s, /** @type {number} */ n) => s.repeat(n);
/** Rounded-square whites, corner cut of 2. @param {number} w @param {number} h */
function whites(w, h) {
  const top = [rep('.', 2) + rep('o', w - 4) + rep('.', 2), '.o' + rep('w', w - 4) + 'o.'];
  return [...top, ...Array(h - 4).fill('o' + rep('w', w - 2) + 'o'), ...[...top].reverse()];
}
/** Closed-eye arc as wide as the eye. @param {number} w */
const happy = (w) => ['.' + rep('o', w - 2) + '.', 'o' + rep('.', w - 2) + 'o'];
/** @param {number} w */
const blinkLine = (w) => ['.' + rep('o', w - 2) + '.'];
const MOUTHS = {
  closed: ['o..o..o', '.oo.oo.'],
  talk: ['o..o..o', '.orrro.', '..ooo..'],
  open: ['o..o..o', 'orrrrro', '.orkro.', '..ooo..'],
  sad: ['..ooo..', '.o...o.'],
  // the ω with its corners curled up and in, one row higher (confused)
  confused: ['.o...o.', 'o..o..o', '.oo.oo.'],
};
const SWEAT = ['..o..', '.oto.', 'otwto', 'ottto', '.ooo.'];
/** @type {Record<string, number[]>} */
const INK = { o: C.outline, w: C.white, r: C.red1, k: C.pink, t: C.teal };

/** @param {Canvas} c @param {number} x @param {number} y @param {string[]} rows */
function stamp(c, x, y, rows) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') c.set(x + i, y + j, INK[ch]); }));
}
/** @param {Canvas} c @param {number} x @param {number} y @param {number} w @param {number} h */
function dot(c, x, y, w = 2, h = 2) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) c.set(x + i, y + j, C.outline);
}
/**
 * 4×4 pupil with its corners rounded off, except the `keep` one ('tr' far, 'bl' near).
 * @param {Canvas} c @param {number} x @param {number} y @param {'tl' | 'tr' | 'bl' | 'br'} keep
 */
function pupil(c, x, y, keep) {
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const corner = (j === 0 ? 't' : j === 3 ? 'b' : '') + (i === 0 ? 'l' : i === 3 ? 'r' : '');
      if (corner.length === 2 && corner !== keep) continue;
      c.set(x + i, y + j, C.outline);
    }
}
/** Heavy lid: grey over the white above `row`, an outline across `row`. @param {Canvas} c @param {number} x @param {number} y @param {number} w @param {number} row */
function lid(c, x, y, w, row) {
  const isWhite = (/** @type {number} */ px, /** @type {number} */ py) => c.get(px, py).join() === C.white.join();
  for (let j = 1; j <= row; j++)
    for (let i = 0; i < w; i++) if (isWhite(x + i, y + j)) c.set(x + i, y + j, j === row ? C.outline : C.grey1);
}
/** @param {Canvas} c @param {number} cx @param {number} cy */
function blush(c, cx, cy) {
  for (let y = Math.floor(cy - 2); y <= cy + 2; y++)
    for (let x = Math.floor(cx - 3); x <= cx + 3; x++) {
      const nx = (x + 0.5 - cx) / 1.9, ny = (y + 0.5 - cy) / 0.9;
      if (nx * nx + ny * ny <= 1) c.set(x, y, C.blush);
    }
}

/**
 * Draw a face onto the face layer.
 * @param {Canvas} c @param {Face} face @param {number} dx head offset x @param {number} dy head offset y
 */
export function drawFace(c, { eyes, mouth, look, small }, dx = 0, dy = 0) {
  const [fx, fy] = [EYE_POS.far[0] + dx, EYE_POS.far[1] + dy];
  const [nx, ny] = [EYE_POS.near[0] + dx, EYE_POS.near[1] + dy];
  const [[fw, fh], [nw, nh]] = [EYE_SIZE.far, EYE_SIZE.near];
  if (eyes === 'A' || eyes === 'B') {
    stamp(c, fx, fy, whites(fw, fh)); stamp(c, nx, ny, whites(nw, nh));
    if (eyes === 'A') {
      const [[pfx, pfy], [pnx, pny]] = look ?? [[1, 1], [3, 4]];
      if (small) { dot(c, fx + pfx + 1, fy + pfy + 1, 1, 1); dot(c, nx + pnx + 1, ny + pny + 1, 1, 1); }
      else { pupil(c, fx + pfx, fy + pfy, 'tr'); pupil(c, nx + pnx, ny + pny, 'bl'); }
    }
    else if (look) {
      // drowsy squint: pupils where asked, then the lids over what's still white
      pupil(c, fx + look[0][0], fy + look[0][1], 'tr'); pupil(c, nx + look[1][0], ny + look[1][1], 'bl');
      lid(c, fx, fy, fw, 3); lid(c, nx, ny, nw, 3);
    } else { lid(c, fx, fy, fw, 3); lid(c, nx, ny, nw, 3); pupil(c, fx + 1, fy + 2, 'tr'); pupil(c, nx + 2, ny + 3, 'bl'); }
  } else if (eyes === 'surprised') {
    // whites one row taller and one row higher; 1 px pupils
    stamp(c, fx, fy - 1, whites(fw, fh + 1)); stamp(c, nx, ny - 1, whites(nw, nh + 1));
    dot(c, fx + 3, fy + 3, 1, 1); dot(c, nx + 4, ny + 3, 1, 1);
  } else if (eyes === 'happy') {
    stamp(c, fx, fy + fh - 4, happy(fw)); stamp(c, nx, ny + nh - 4, happy(nw));
  } else {
    stamp(c, fx, fy + fh - 3, blinkLine(fw)); stamp(c, nx, ny + nh - 3, blinkLine(nw));
  }
  const by = (eyes === 'happy' ? 29.5 : 30.3) + dy;
  blush(c, 24.2 + dx, by); blush(c, 38 + dx, by);
  stamp(c, MOUTH_POS[0] + dx, MOUTH_POS[1] + dy - (mouth === 'confused' ? 1 : 0), MOUTHS[mouth]);
}

/**
 * Outlined sweat drop, drawn on the fx layer (front group) so it shows over a hat.
 * @param {Canvas} c @param {number} dx head offset x @param {number} dy head offset y
 */
export function drawSweat(c, dx = 0, dy = 0) {
  stamp(c, SWEAT_POS[0] + dx, SWEAT_POS[1] + dy, SWEAT);
}

/**
 * The pixels drawFace would set, for tests. @param {Face} face @param {number} dx @param {number} dy
 * @returns {number[][]}
 */
export function facePixels(face, dx = 0, dy = 0) {
  const c = new Canvas(64, 64);
  drawFace(c, face, dx, dy);
  const out = [];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (c.get(x, y)[3] === 255) out.push([x, y]);
  return out;
}
