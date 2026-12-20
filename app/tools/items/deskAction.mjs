// Desk-right items (deskAction spot, frame x 46–55, standing on the desk top at y 50), drawn as pixel
// grids. Each has an idle loop (frames for the item sprite) and a held version for its moment, drawn
// into the companion's hands layer. Light from the top left. `o` is always the outline.
import { grid } from '../grid.mjs';
import { C } from '../palette.mjs';

// ---- mug (Simple): red with a white glint, coffee on top, handle toward Moyu (left) ----
const MUG_KEY = { o: 'outline', r: 'red1', R: 'red2', w: 'white', k: 'wood3', K: 'wood4' };
/** Top-left of the mug on the desk (its bottom row sits on y 50). */
export const MUG_AT = { x: 48, y: 43 };
const MUG = [
  '..oooooo', // 43
  '..okkkKo', // 44
  'ooowrrRo', // 45
  'o.owrrRo', // 46
  'o.orrrRo', // 47
  'ooorrrRo', // 48
  '..orrrRo', // 49
  '..oooooo', // 50
];
// held up: the handle turns to the right, under the hand
const MUG_HELD = [
  'oooooo..',
  'okkkKo..',
  'owrrRooo',
  'owrrRo.o',
  'orrrRo.o',
  'orrrRooo',
  'orrrRo..',
  'oooooo..',
];

/** Steam: two wavy wisps (grey2, readable on light and dark) whose wave travels up one row per frame. */
const WAVE = [0, 0, 1, 1];
/** [x offset from the mug's left, lowest dy, highest dy, wave phase] per wisp. */
const WISPS = [[2, -2, -6, 0], [5, -2, -4, 2]];
/** Steam loop timing (ms per frame): one full wave in 1.5 s. */
export const MUG_LOOP = [375, 375, 375, 375];

/** @param {import('../png.mjs').Canvas} c @param {number} x @param {number} y @param {number} k */
function drawSteam(c, x, y, k) {
  for (const [ox, lo, hi, ph] of WISPS)
    for (let dy = lo; dy >= hi; dy--) c.set(x + ox + WAVE[(((dy + k + ph) % 4) + 4) % 4], y + dy, C.grey2);
}

/** The mug on the desk, one canvas per steam frame. */
export function drawMugFrames() {
  return MUG_LOOP.map((_, k) => {
    const c = grid(MUG, MUG_KEY, MUG_AT);
    drawSteam(c, MUG_AT.x, MUG_AT.y, k);
    return c;
  });
}

/** The desk mug in the hands layer, in front of the hand grabbing or letting go of it. @param {import('../png.mjs').Canvas} c @param {number} [steam] */
export function drawMugOnDesk(c, steam) {
  c.draw(grid(MUG, MUG_KEY, MUG_AT));
  if (steam !== undefined) drawSteam(c, MUG_AT.x, MUG_AT.y, steam);
}

/**
 * The mug lifted in the near hand, turned so the handle is on the right, under the hand (drawn
 * before the hand). Grabbing and putting down use the desk sprite with the hand over its handle.
 * @param {import('../png.mjs').Canvas} c @param {number[]} hand @param {number} [steam] steam frame, or none
 */
export function drawMugHeld(c, [hx, hy], steam) {
  const at = { x: hx - 7, y: hy - 4 };
  c.draw(grid(MUG_HELD, MUG_KEY, at));
  if (steam !== undefined) drawSteam(c, at.x, at.y, steam);
}

// ---- desk cat (milestone: 10 passed): a grey and silver tabby loaf facing Moyu, tail curling up behind ----
// o outline, O silver coat, S grey (stripes, belly), L light silver (cheek, top), w white muzzle, p pink nose, e eye
const CAT_KEY = { o: 'outline', O: 'grey2', S: 'grey3', L: 'grey1', w: 'white', p: 'pink', e: 'outline' };
/** Top-left of the cat grid on the desk (its bottom row sits on y 50). */
export const CAT_AT = { x: 46, y: 41 };
/** Rows y 41–50; the tail (rows 0–3) is laid over per loop frame. */
const CAT_BODY = [
  '..........', // 41 (tail only)
  '..o.o.....', // 42 ear tips
  '.oOoOo....', // 43 ears
  'oLOOOOoooo', // 44 head top, back line
  'oOeOeOSOSo', // 45 eyes, stripes
  'oOOpOOSOSo', // 46 nose
  'owwwOOOOOo', // 47 muzzle
  '.owwSOSOOo', // 48
  '..oSSSSSSo', // 49 belly shade
  '...ooooooo', // 50 (7 wide: the pivot lands on col 6)
];
/** Eyes shut (petted): shade squints instead of the dark dots. */
const CAT_EYES_SHUT = 'oOSOSOSOSo';
const EYE_ROW = 4;
/** The tail per loop frame, rows y 41–44; '.' keeps the body pixel. Its base opens the back line at col 8. */
const TAILS = [
  ['.......oo.', '......oOOo', '.......oOo', '........O.'], // tip curls toward Moyu
  ['........o.', '.......oOo', '.......oOo', '........O.'], // straight up
  ['.......oo.', '......oOOo', '.......oOo', '........O.'], // curls again
  ['..........', '........oo', '.......oOo', '........O.'], // tip flicks back
];
/** Tail loop timing: slow sway, quick flick. */
export const CAT_LOOP = [700, 600, 700, 400];

/** @param {number} k loop frame @param {boolean} [shut] eyes shut (petted) */
function catRows(k, shut = false) {
  const rows = CAT_BODY.slice();
  if (shut) rows[EYE_ROW] = CAT_EYES_SHUT;
  TAILS[k % TAILS.length].forEach((t, j) => {
    rows[j] = [...rows[j]].map((ch, i) => (t[i] !== '.' ? t[i] : ch)).join('');
  });
  return rows;
}

/** The cat on the desk, one canvas per tail frame. */
export function drawCatFrames() {
  return CAT_LOOP.map((_, k) => grid(catRows(k), CAT_KEY, CAT_AT));
}

/** The cat in the hands layer while Moyu pets it (drawn before the hand, which lies on its back). @param {import('../png.mjs').Canvas} c @param {{ tail?: number, shut?: boolean }} o */
export function drawCatPetted(c, o) {
  c.draw(grid(catRows(o.tail ?? 0, o.shut), CAT_KEY, CAT_AT));
}
