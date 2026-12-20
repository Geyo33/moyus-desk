// Hair, drawn as pixel grids on the neutral 64×64 frame (crown at 32,11; head outline x 20–47, y 11–36;
// eyes from y 20). Facing left, light from the top left. Each style has bangs (`main`, over the head) and
// usually a back part (behind the head and torso). Under a hat, the parts start at HAT_LINE (hidden by the
// hat's bottom edge, the grad cap band being the narrowest at x 21–45, y 15) and hug the head there, flaring
// out 1 px per row below it, so nothing sticks out above or beside any hat; new edges get the outline.
// Letters: o outline, d dark, m mid, l light, s shine. Colours per style.
import { Canvas } from '../png.mjs';
import { grid } from '../grid.mjs';
import { C } from '../palette.mjs';
import { headMask } from '../shapes.mjs';

/** Rows above this y are under the hat. */
export const HAT_LINE = 15;
const X0 = 17;

const HEAD = headMask(0, 0);
/** The head's x span on row y (outline included). @param {number} y */
function headSpan(y) {
  let a = -1, b = -1;
  for (let x = 0; x < 64; x++) if (HEAD.has(x, y)) { if (a < 0) a = x; b = x; }
  return [a, b];
}

/** The "under a hat" version of a part: from HAT_LINE down, within the head span grown 1 px per row. @param {Canvas} c */
export function underHat(c) {
  const out = new Canvas(c.w, c.h);
  const [ha, hb] = headSpan(HAT_LINE);
  for (let y = HAT_LINE; y < c.h; y++) {
    const g = y - HAT_LINE;
    for (let x = 0; x < c.w; x++) {
      const p = c.get(x, y);
      if (p[3] && x >= ha - g && x <= hb + g) out.set(x, y, p);
    }
  }
  // Pixels that lost a neighbour get the outline, except along the top row, which hides under the hat.
  const edge = (/** @type {number} */ x, /** @type {number} */ y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => c.get(x + dx, y + dy)[3] && !out.get(x + dx, y + dy)[3] && y + dy >= HAT_LINE);
  const marks = [];
  for (let y = HAT_LINE; y < c.h; y++) for (let x = 0; x < c.w; x++) if (out.get(x, y)[3] && edge(x, y)) marks.push([x, y]);
  for (const [x, y] of marks) out.set(x, y, C.outline);
  return out;
}

/**
 * @param {{ main: string[], mainY: number, back?: string[], backY?: number, key: Record<string, string> }} h
 * @returns {{ main: Canvas, back?: Canvas, hat_main: Canvas, hat_back?: Canvas }}
 */
function hair(h) {
  const main = grid(h.main, h.key, { x: X0, y: h.mainY });
  const back = h.back ? grid(h.back, h.key, { x: X0, y: h.backY ?? h.mainY }) : undefined;
  return { main, hat_main: underHat(main), ...(back ? { back, hat_back: underHat(back) } : {}) };
}

// ---- short crop (Simple, m): dark brown, short fringe combed toward the face, neat at the back ----
const CROP_KEY = { o: 'outline', d: 'wood4', m: 'wood3', l: 'wood2', s: 'wood1' };
//  x: 17                               50
const CROP = [
  '.............oo.....oo............', // 7
  '............olmo...ommo...........', // 8
  '..........oollmmooommmoo..........', // 9
  '.......oollsslmmmmmmmmmoo.........', // 10
  '.....oolslllmmmmmmmmmmmddoo.......', // 11
  '....olssllmmmmmmmmmmmmmmmddo......', // 12
  '...olllmmmmmmmmmmmmmmmmmmmddo.....', // 13
  '..ollmmmmmmdmmmmmdmmmmmmmmmddo....', // 14
  '..olmmmmmmdmmmmmdmmmmdmmmmmmddo...', // 15
  '.ommmmmmmdmmmmmdmmmmdmmmmmmmmddo..', // 16
  '.ommmmooommmmoommooooommmmmmmddo..', // 17
  '.ommoo...omoo..oo.....oommmmmddo..', // 18
  '.ooo.....oo.............oodddddo..', // 19
  '..........................oodddo..', // 20
  '............................ooo...', // 21
  '..................................', // 22
  '..................................', // 23
  '..................................', // 24
];

export function drawCrop() {
  return hair({ main: CROP, mainY: 7, key: CROP_KEY });
}

// ---- bob (Simple, f): blue-black, blunt bangs with a small split, sides to the jaw, a shine ring ----
const BOB_KEY = { o: 'outline', d: 'navy2', m: 'navy1', l: 'blue', s: 'white' };
const BOB = [
  '...........ooooooooooo............', // 8
  '........ooommmmmmmmmmmooo.........', // 9
  '......oommmmmmmmmmmmmmmmmoo.......', // 10
  '....oommlllllllllmmmmmmmmmmoo.....', // 11
  '...ommlllllmmmmmmlllmmmmmmmmmo....', // 12
  '..ommmllmmmmmmmmmmmmlmmmmmmmmmo...', // 13
  '..ommmmmmmmmmmmmmmmmmmmmmmmmmmdo..', // 14
  '.ommmmmmmdmmmmmmmdmmmmmmmmmmmmdo..', // 15
  '.ommmmmmmdmmmmmmmdmmmmmmmmmmmmddo.', // 16
  '.ommmmmmmdmmoommmdmmmmmmmmmmmmddo.', // 17
  '.ommdmoooooo..oooooooommmmmmmmddo.', // 18
  '.ommdo................omdmmmdmddo.', // 19
  '.odmo..................odmmmdmddo.', // 20
  '.odmo..................odmmmdmddo.', // 21
  '.odmo..................odmmmdmddo.', // 22
  '.odmo..................odmmmdmddo.', // 23
  '.odmo..................odmmmdmddo.', // 24
  '.odmo..................odmmmdmddo.', // 25
  '.odmo..................oddmmdmddo.', // 26
  '.odmo..................oddmmdmddo.', // 27
  '..omo...................odmmdmddo.', // 28
  '..omo...................odmmdmddo.', // 29
  '...o....................odmmdmdo..', // 30
  '.........................ommmmdo..', // 31
  '.........................ommmmo...', // 32
  '..........................oooo....', // 33
];

export function drawBob() {
  return hair({ main: BOB, mainY: 8, key: BOB_KEY });
}

// ---- fluffy side part (Nice, m): blond, cloud-like volume, fringe swept toward the face ----
const FLUFFY_KEY = { o: 'outline', D: 'wood2', d: 'gold', m: 'yellow', l: 'paper1' };
const FLUFFY = [
  '...........oooo....oooo...........', // 3
  '.........oolllmoo.ommmmoo.........', // 4
  '.......oolmmmmmmmodmlllmmoo.......', // 5
  '.....oollmmmmmmmmmmmmmmmmmmoo.....', // 6
  '....omlmmmmmmmmmmmmmmmmmmmmmmoo...', // 7
  '...omlmmmmmmmmmmmmmmmmmmmmmmmmdo..', // 8
  '..omlmmmmmmmmmmmmmlmmmmmmmmmmmddo.', // 9
  '.omlmmmmmmdmlmmmmlmmdmmlllmmmmdddo', // 10
  '.omlmmmmmdmlmmmdlmmdmmmdmmmmmmdddo', // 11
  '.ommmmmmdmlmmmdmmmdmmmdmmmmmmmdddo', // 12
  '.ommmmmdmmmmmdmmmdmmmmdmmmmmmddddo', // 13
  'ommdmmmdmmmmdmmmmdmmmdmmmmmmmddddo', // 14
  'ommdmmdmmmmdmmmmdmmmmmmmmdmmmmdddo', // 15
  'omdmmdmmmmmdmDodmDoooommmmdmmmdddo', // 16
  'omdmmdmDoomdDo.oDo....ommmdmmmdddo', // 17
  'ommmmmDo..oDo..oo......ommmddddddo', // 18
  'ommdooo...oo............ommddddddo', // 19
  '.omo....................ommdddddDo', // 20
  '.odo.....................omdddddo.', // 21
  '..o......................oDooddDo.', // 22
  '..........................o..oDo..', // 23
  '.............................oo...', // 24
];

export function drawFluffy() {
  return hair({ main: FLUFFY, mainY: 3, key: FLUFFY_KEY });
}

// ---- long hair with a low ponytail (Nice, f): ginger, curtain bangs, the tail hangs behind the back ----
const PONY_KEY = { o: 'outline', d: 'wood2', m: 'orange', l: 'yellow', t: 'navy1' };
const PONY = [
  '...........ooooooooooo............', // 8
  '........ooolllmmllmmmmooo.........', // 9
  '......oollmmmmdmmmllmmmmmoo.......', // 10
  '....oomlmmmmmmdmmmmdmmmmmmmoo.....', // 11
  '...ommmdmmmmmmdmmmmmdmmmmmmmmo....', // 12
  '..ommldmmmmdmmdmmmlmmdmmmmmmmmo...', // 13
  '..omlmdmmmdmmoommmmlmdmmmmmmmmmo..', // 14
  '.ommmdmmmdmmo..omomlmmodmmmmmmmo..', // 15
  '.ommmdmmdmmo....ooomlmodmmmmmmmdo.', // 16
  '.olmdmmdmmo.......omlmodmmdmmmmdo.', // 17
  '.olmdmdmoo.........omlmodmdmmmmdo.', // 18
  '.ommmmoo...........omlmodmmdmmmdo.', // 19
  'olmdmo..............olmodmmdmmmdo.', // 20
  'olmdo...............olmodmmmdmmdo.', // 21
  'olmdo................olmodmmdmmdo.', // 22
  'olmdo................olmodlmdmmdo.', // 23
  'olmdo................olmoomlmdmdo.', // 24
  'olmdo................olmo.olmdmdo.', // 25
  'ommdo.................omo.ommdmo..', // 26
  '.omdo.................omo..ommmo..', // 27
  '.omdo.................omo..oooo...', // 28
  '.ommo..................oo.........', // 29
  '..omo..................o..........', // 30
  '..oo...................o..........', // 31
  '..................................', // 32
];
const PONY_BACK = [
  '....................................', // 26
  '...........................oooo.....', // 27
  '...........................ommo.....', // 28
  '..........................ommmmo....', // 29
  '...........................otttto...', // 30
  '...........................ommmmmo..', // 31
  '...........................ommmmmo..', // 32
  '...........................omlmdmmo.', // 33
  '...........................omlmdmmo.', // 34
  '............................olmmdmdo', // 35
  '............................olmmdmdo', // 36
  '............................ommmmddo', // 37
  '............................ommmmdo.', // 38
  '............................ommmmdo.', // 39
  '.............................ommmdo.', // 40
  '.............................ommdmo.', // 41
  '.............................ommdmo.', // 42
  '.............................ommdo..', // 43
  '.............................ommo...', // 44
  '.............................ommo...', // 45
  '............................ommo....', // 46
  '............................omo.....', // 47
  '............................oo......', // 48
  '....................................', // 49
];

export function drawPonytail() {
  return hair({ main: PONY, mainY: 8, back: PONY_BACK, backY: 26, key: PONY_KEY });
}
