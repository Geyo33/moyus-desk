// Generates the companion's source layers and the cosmetic items, as an artist would export them
// from an editor: art/companion/<layer>/<tag>/<n>.png, art/items/<id>/{meta.json,<part>.png,<part>.anchors.png}.
// Drawn directly facing left, in screen space (no mirroring anywhere). Shapes live in
// shapes.mjs, face stamps in face.mjs; every pose is a few numbers in POSES below.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Canvas } from './png.mjs';
import { C, MARKER_RGBA } from './palette.mjs';
import { bodyAnchorOf, crownOf, drawArms, drawDesk, drawHead, drawTorso, headMask, sleeveMask } from './shapes.mjs';
import { drawFace, drawSweat } from './face.mjs';
import { drawPurr, drawQuestion, drawSparkles, drawTapLines, drawZ } from './props.mjs';
import { drawItems } from './items.mjs';
import { drawBoardPlain } from './items/boards.mjs';
import { drawChalkFont } from './chalk.mjs';

const W = 64, H = 64;
const ART = fileURLToPath(new URL('../art/', import.meta.url));

/** @typedef {import('./face.mjs').Face} Face */
/** @typedef {[number, number, 's' | 'm' | 'l']} Zee z glyph top-left and size */
/**
 * @typedef {import('./shapes.mjs').Pose & { ms: number, face: Face, sweat?: boolean, sparkle?: number[][], question?: number[], z?: Zee[], tap?: boolean,
 *   hideDesk?: boolean, purr?: number }} Frame hideDesk = the desk action item is drawn in this frame (held), so its desk sprite hides; purr = purr marks step
 */

const A = /** @type {Face} */ ({ eyes: 'A', mouth: 'closed' });
const TALK = /** @type {Face} */ ({ eyes: 'A', mouth: 'talk' });
// Near hand on the way up and raised (beside the head, which is nudged up 1 px while raised).
const HAND_LOW = [42, 38], HAND_MID = [48, 26], HAND_UP = [52, 15];

/** Reading the open book: pupils low, far pupil x = fx, near pupil x = nx (drifting along a line). */
const READ = (/** @type {number} */ fx, /** @type {number} */ nx) => /** @type {Face} */ ({ eyes: 'A', mouth: 'closed', look: [[fx, 3], [nx, 4]] });
/** Nervous exam eyes: 1 px pupils, low. */
const NERV = (/** @type {number} */ fx, /** @type {number} */ nx) => /** @type {Face} */ ({ eyes: 'A', mouth: 'closed', look: [[fx, 4], [nx, 5]], small: true });
const HAPPY = /** @type {Face} */ ({ eyes: 'happy', mouth: 'closed' });
const CHEER = /** @type {Face} */ ({ eyes: 'happy', mouth: 'open' });
const SLUMP = /** @type {Face} */ ({ eyes: 'B', mouth: 'sad' });
const PAT = /** @type {Face} */ ({ eyes: 'blink', mouth: 'closed' });
const LAZY = /** @type {Face} */ ({ eyes: 'B', mouth: 'closed' });
/** Cross-eyed (pupils turned in; drowsy turns them out) with the curled ω. */
const CONFUSED = /** @type {Face} */ ({ eyes: 'A', mouth: 'confused', look: [[3, 2], [0, 2]] });
const SHUT = /** @type {Face} */ ({ eyes: 'blink', mouth: 'closed' });
const SNORE = /** @type {Face} */ ({ eyes: 'blink', mouth: 'talk' });
const SURPRISED = /** @type {Face} */ ({ eyes: 'surprised', mouth: 'talk' });
/** Drowsy: lazy lids over wall-eyed pupils (far, near pupil top-left). @param {[number, number]} far @param {[number, number]} near */
const DROWSY = (far, near) => /** @type {Face} */ ({ eyes: 'B', mouth: 'closed', look: [far, near] });

/** ~4 s exam loop: scribble, stare at the paper, scribble, panicked look up, scribble. @returns {Frame[]} */
function examFrames() {
  const spots = [[32, 45], [33, 46], [35, 45], [34, 46]];
  /** @param {number} n @returns {Frame[]} */
  const burst = (n) => Array.from({ length: n }, (_, i) => ({
    ms: 90, head: [0, 2], torso: 1, prop: /** @type {const} */ ('pencil'), hand: spots[i % 4], sweat: true,
    face: i % 4 < 2 ? NERV(2, 3) : NERV(3, 4),
  }));
  return [
    ...burst(8),
    { ms: 500, head: [0, 2], torso: 1, prop: 'pencil', hand: [33, 45], sweat: true, face: NERV(2, 3) },
    ...burst(6),
    { ms: 120, head: [0, 1], prop: 'pencil', hand: [34, 44], sweat: true, face: { eyes: 'surprised', mouth: 'closed' } },
    { ms: 450, head: [0, 0], prop: 'pencil', hand: [34, 44], sweat: true, face: { eyes: 'surprised', mouth: 'talk' } },
    ...burst(8),
  ];
}

/** ~4 s waiting loop: taps the desk, blinks, taps, glances at the envelope. @returns {Frame[]} */
function waitingFrames() {
  const down = [44, 49], up = [44, 47];
  /** @returns {Frame[]} */
  const taps = () => [0, 1, 2].flatMap(() => [
    { ms: 130, head: [0, 0], hand: up, envelope: true, face: LAZY },
    { ms: 130, head: [0, 0], hand: down, envelope: true, face: LAZY, tap: true },
  ]);
  return [
    ...taps(),
    { ms: 400, head: [0, 0], hand: down, envelope: true, face: LAZY },
    { ms: 120, head: [0, 0], hand: down, envelope: true, face: SHUT },
    ...taps(),
    // leans towards the envelope, pupils left and low
    { ms: 160, head: [-1, 1], hand: down, envelope: true, face: { eyes: 'A', mouth: 'closed', look: [[0, 2], [0, 3]] } },
    { ms: 900, head: [-1, 1], hand: down, envelope: true, face: { eyes: 'A', mouth: 'closed', look: [[0, 3], [0, 4]] } },
    { ms: 300, head: [0, 0], hand: down, envelope: true, face: LAZY },
  ];
}

/** ~2.8 s: reach, hand on the cat's back, six strokes with purring, a pause, hand back. @returns {Frame[]} */
function catFrames() {
  const LOOK = /** @type {Face} */ ({ eyes: 'A', mouth: 'closed', look: [[3, 3], [4, 4]] });
  /** @type {Frame[]} */
  const strokes = [0, 1, 2, 3, 4, 5].map((i) => ({
    ms: 260, head: [0, 1], hand: i % 2 ? [52, 40] : [54, 41], prop: 'cat', cat: { tail: i % 4, shut: true }, hideDesk: true, purr: i, face: HAPPY,
  }));
  return [
    { ms: 220, head: [0, 0], hand: [43, 45], face: LOOK },
    { ms: 200, head: [0, 0], hand: [51, 39], prop: 'cat', cat: { tail: 1 }, hideDesk: true, face: LOOK },
    ...strokes,
    { ms: 400, head: [0, 1], hand: [53, 40], prop: 'cat', cat: { tail: 2, shut: true }, hideDesk: true, purr: 0, face: HAPPY },
    { ms: 200, head: [0, 0], hand: [48, 38], prop: 'cat', cat: { tail: 0 }, hideDesk: true, face: A },
    { ms: 220, head: [0, 0], hand: [43, 46], face: A },
  ];
}

/** @type {Record<string, Frame[]>} */
export const POSES = {
  idle: [
    { ms: 320, head: [0, 0], face: A },
    { ms: 220, head: [0, 0], face: A },
    { ms: 320, head: [0, 1], torso: 1, face: A },
    { ms: 260, head: [0, 1], torso: 1, face: A },
    { ms: 110, head: [0, 1], torso: 1, face: { eyes: 'blink', mouth: 'closed' } },
    { ms: 260, head: [0, 0], face: A },
  ],
  raise_hand_in: [
    { ms: 90, head: [0, 0], hand: HAND_LOW, face: { eyes: 'surprised', mouth: 'talk' } },
    { ms: 90, head: [0, -1], hand: HAND_MID, face: TALK },
    { ms: 140, head: [0, -1], hand: HAND_UP, face: TALK },
  ],
  raise_hand_hold: [
    { ms: 260, head: [0, -1], hand: HAND_UP, face: TALK },
    { ms: 260, head: [0, -1], hand: [HAND_UP[0] - 1, HAND_UP[1] - 1], face: TALK },
  ],
  raise_hand_out: [
    { ms: 90, head: [0, -1], hand: HAND_MID, face: A },
    { ms: 90, head: [0, 0], hand: HAND_LOW, face: A },
  ],
  // calm base loop (~5 s): reading along a line, breathing, one blink
  studying: [
    { ms: 700, head: [0, 1], face: READ(0, 1) },
    { ms: 700, head: [0, 1], face: READ(1, 2) },
    { ms: 700, head: [0, 2], torso: 1, face: READ(2, 3) },
    { ms: 600, head: [0, 2], torso: 1, face: READ(2, 3) },
    { ms: 120, head: [0, 2], torso: 1, face: { eyes: 'blink', mouth: 'closed' } },
    { ms: 700, head: [0, 1], face: READ(0, 1) },
    { ms: 700, head: [0, 1], face: READ(1, 2) },
    { ms: 700, head: [0, 2], torso: 1, face: READ(2, 3) },
  ],
  // a studying moment (~2.4 s): bent arm up, rubs the side of the head, cross-eyed and confused, a ? bobbing
  study_scratch: [
    { ms: 160, head: [0, 1], hand: [43, 31], elbow: [48, 38], face: { eyes: 'A', mouth: 'closed', look: [[3, 1], [4, 1]] } },
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
      ms: 260, head: [0, 1], hand: i % 2 ? [46, 24] : [45, 26], elbow: i % 2 ? [51, 34] : [50, 35],
      face: CONFUSED, question: [51, i % 4 < 2 ? 2 : 1],
    })),
    { ms: 180, head: [0, 1], hand: [43, 31], elbow: [48, 38], face: READ(1, 2) },
  ],
  // a studying moment (~1.7 s): lifts the pencil and spins it twice in front of the chest, eyes on it
  study_twirl: [
    { ms: 140, head: [0, 1], prop: 'pencil', hand: [32, 44], face: READ(1, 2) },
    ...Array.from({ length: 16 }, (_, i) => ({
      ms: 90, head: [0, 1], prop: /** @type {const} */ ('pencilFront'), hand: [31, 41], turn: (i % 8) * 45,
      face: /** @type {Face} */ ({ eyes: 'A', mouth: 'closed', look: [[1, 4], [2, 5]] }),
    })),
    { ms: 160, head: [0, 1], prop: 'pencil', hand: [32, 45], face: READ(1, 2) },
  ],
  // a studying moment: the near hand turns the right page over to the left
  study_page: [
    { ms: 160, head: [0, 1], hand: [36, 44], page: 1, face: READ(2, 3) },
    { ms: 160, head: [0, 1], hand: [30, 37], page: 2, face: { eyes: 'A', mouth: 'talk', look: [[1, 2], [2, 3]] } },
    { ms: 180, head: [0, 1], hand: [33, 45], page: 3, face: READ(0, 2) },
    { ms: 220, head: [0, 1], hand: [30, 48], face: READ(0, 1) },
  ],
  // nods twice, then jots it down
  noted: [
    { ms: 220, head: [0, 0], face: HAPPY },
    { ms: 220, head: [0, 2], torso: 1, face: HAPPY },
    { ms: 220, head: [0, 0], face: HAPPY },
    { ms: 220, head: [0, 2], torso: 1, face: HAPPY },
    { ms: 200, head: [0, 1], prop: 'pencil', hand: [32, 45], face: READ(2, 3) },
    { ms: 200, head: [0, 1], prop: 'pencil', hand: [34, 45], face: READ(2, 3), marks: [[29, 48]] },
    { ms: 200, head: [0, 1], prop: 'pencil', hand: [32, 45], face: READ(1, 3), marks: [[29, 48], [31, 48]] },
    { ms: 520, head: [0, 1], prop: 'pencil', hand: [34, 45], face: READ(1, 3), marks: [[29, 48], [31, 48], [30, 50]] },
  ],
  exam: examFrames(),
  passed_in: [{ ms: 120, head: [0, 0], hand: [48, 30], prop: 'diploma', face: { eyes: 'surprised', mouth: 'talk' } }],
  // bounce between head 0 and -1: at -2 the beanie pom would be cut by 2 px
  passed: [
    { ms: 300, head: [0, 0], hand: [52, 18], prop: 'diploma', face: CHEER, sparkle: [[56, 5]] },
    { ms: 300, head: [0, -1], torso: -1, hand: [52, 17], prop: 'diploma', face: CHEER, sparkle: [[60, 10], [45, 3]] },
    { ms: 300, head: [0, 0], hand: [52, 18], prop: 'diploma', face: CHEER, sparkle: [[57, 4]] },
    { ms: 300, head: [0, -1], torso: -1, hand: [52, 17], prop: 'diploma', face: CHEER, sparkle: [[44, 4], [60, 11]] },
  ],
  // shock, slump (the one sad mouth), cheek pat, sits back up
  failed: [
    { ms: 250, head: [0, 1], face: { eyes: 'surprised', mouth: 'closed' } },
    { ms: 1400, head: [0, 4], torso: 1, face: SLUMP },
    { ms: 300, head: [0, 4], torso: 1, face: { eyes: 'blink', mouth: 'sad' } },
    { ms: 700, head: [0, 4], torso: 1, face: SLUMP },
    { ms: 200, head: [0, 1], hand: [40, 32], far: [23, 32], face: PAT },
    { ms: 160, head: [0, 1], hand: [39, 31], far: [24, 31], face: { eyes: 'blink', mouth: 'talk' } },
    { ms: 160, head: [0, 1], hand: [40, 32], far: [23, 32], face: PAT },
    { ms: 160, head: [0, 1], hand: [39, 31], far: [24, 31], face: { eyes: 'blink', mouth: 'talk' } },
    { ms: 1000, head: [0, -1], face: { eyes: 'A', mouth: 'closed', look: [[1, 2], [1, 3]] } },
  ],
  // nods off sitting up: lazy eyes, head sinks, one jerk awake, asleep
  doze_in: [
    { ms: 600, head: [0, 1], face: READ(1, 2) },
    { ms: 700, head: [0, 2], face: LAZY },
    { ms: 700, head: [0, 3], torso: 1, face: LAZY },
    { ms: 500, head: [0, 4], torso: 1, face: SHUT },
    { ms: 220, head: [0, 0], face: SURPRISED },
    { ms: 800, head: [0, 2], face: LAZY },
    { ms: 900, head: [0, 4], torso: 1, face: SHUT },
  ],
  // asleep: slow breathing, snore mouth, z's floating up (fx layer, over hats)
  doze: [
    { ms: 900, head: [0, 4], torso: 1, face: SHUT, z: [[47, 14, 's']] },
    { ms: 900, head: [0, 5], torso: 1, face: SNORE, z: [[48, 10, 'm'], [46, 15, 's']] },
    { ms: 900, head: [0, 4], torso: 1, face: SHUT, z: [[50, 5, 'l'], [47, 11, 'm']] },
    { ms: 900, head: [0, 5], torso: 1, face: SNORE, z: [[51, 1, 'l'], [48, 7, 'l']] },
  ],
  // wakes with a start
  wake: [
    { ms: 160, head: [0, 1], face: SURPRISED, sweat: true },
    { ms: 160, head: [0, -1], torso: -1, face: SURPRISED, sweat: true },
    { ms: 300, head: [0, 0], face: { eyes: 'surprised', mouth: 'closed' }, sweat: true },
    { ms: 500, head: [0, 0], face: SHUT },
    { ms: 400, head: [0, 0], face: A },
  ],
  // drowsy: still reading, heavy lids over wall-eyed pupils drifting apart, slow breathing
  drowsy: [
    { ms: 1100, head: [0, 2], face: DROWSY([0, 3], [3, 4]) },
    { ms: 1100, head: [0, 2], face: DROWSY([0, 3], [3, 4]) },
    { ms: 1100, head: [0, 3], torso: 1, face: DROWSY([0, 3], [4, 4]) },
    { ms: 450, head: [0, 3], torso: 1, face: SHUT },
    { ms: 1100, head: [0, 3], torso: 1, face: DROWSY([0, 3], [4, 4]) },
    { ms: 1100, head: [0, 2], face: DROWSY([0, 3], [3, 4]) },
    { ms: 700, head: [0, 3], torso: 1, face: SHUT },
    { ms: 300, head: [0, 2], face: DROWSY([0, 3], [3, 4]) },
  ],
  // waiting for grades: taps the desk, glances at the envelope
  waiting: waitingFrames(),
  // desk mug moment: reach, grab the handle, lift, sip with happy eyes, "ahh", put it back
  moment_mug: [
    { ms: 220, head: [0, 0], hand: [43, 46], face: { eyes: 'A', mouth: 'closed', look: [[3, 3], [4, 4]] } },
    // at the desk the mug stands in front of the hand (drawn after it, same pixels as the desk sprite)
    { ms: 200, head: [0, 0], hand: [49, 47], prop: 'mugDesk', steam: 1, hideDesk: true, face: { eyes: 'A', mouth: 'closed', look: [[3, 3], [4, 4]] } },
    { ms: 160, head: [0, 0], hand: [45, 39], prop: 'mug', steam: 2, hideDesk: true, face: A },
    { ms: 180, head: [0, 0], hand: [38, 36], prop: 'mug', hideDesk: true, face: SHUT },
    // the sip: rim at the mouth, head tipped back a little
    { ms: 700, head: [0, -1], hand: [34, 34], prop: 'mug', hideDesk: true, face: SHUT },
    { ms: 400, head: [0, 0], hand: [41, 37], prop: 'mug', steam: 3, hideDesk: true, face: CHEER },
    { ms: 200, head: [0, 0], hand: [46, 41], prop: 'mug', steam: 0, hideDesk: true, face: HAPPY },
    { ms: 200, head: [0, 0], hand: [49, 47], prop: 'mugDesk', steam: 1, hideDesk: true, face: HAPPY },
    { ms: 220, head: [0, 0], hand: [43, 46], face: A },
  ],
  // desk cat moment: a hand on its back, slow strokes; its eyes close, its tail sways, it purrs
  moment_cat: catFrames(),
  // face click: surprised wobble, then a giggle
  boop: [
    { ms: 110, head: [-1, 0], face: SURPRISED },
    { ms: 110, head: [1, 0], face: SURPRISED },
    { ms: 110, head: [-1, 0], face: SURPRISED },
    { ms: 140, head: [0, 0], face: { eyes: 'surprised', mouth: 'closed' } },
    { ms: 420, head: [0, -1], torso: -1, face: CHEER },
    { ms: 200, head: [0, 0], face: HAPPY },
  ],
};
/** The goofy twin of a loop: same frames and timings, the curled ω on every frame (swapped in now and then). @param {Frame[]} fr */
const goofy = (fr) => fr.map((f) => ({ ...f, face: /** @type {Face} */ ({ ...f.face, mouth: 'confused' }) }));
POSES.idle_goofy = goofy(POSES.idle);
POSES.studying_goofy = goofy(POSES.studying);
/** Twin tag → the tag whose config (loop) it copies. */
const TWIN_OF = { idle_goofy: 'idle', studying_goofy: 'studying' };

/**
 * Sheet layout written into the config: layer groups (sheet columns), the renderer's draw order
 * (groups and `item:<layer>` spots for cosmetics), the anchors every frame must have, and the desk
 * spots where desk items stand (bottom-centre pivot, frame coordinates).
 */
const SHEET_LAYOUT = {
  groups: { torso: ['torso'], head: ['head', 'face'], desk: ['desk'], front: ['hands'], sleeves: ['sleeves'], fx: ['fx'] },
  drawOrder: [
    'item:background', 'board', 'chalk', 'item:hairBack', 'torso', 'item:outfit', 'head', 'item:face', 'item:bangs', 'item:head',
    'desk', 'item:deskDecor', 'item:deskAction', 'front', 'sleeves', 'fx',
  ],
  anchors: ['head', 'body'],
  spots: { deskDecor: { x: 8, y: 50 }, deskAction: { x: 52, y: 50 } },
};

/** @param {Frame} f */
function drawFaceLayer(f) {
  const c = new Canvas(W, H);
  drawFace(c, f.face, f.head[0], f.head[1]);
  return c;
}
/** Effects over everything, hats included (front group). @param {Frame} f */
function drawFx(f) {
  const c = new Canvas(W, H);
  if (f.sweat) drawSweat(c, f.head[0], f.head[1]);
  if (f.sparkle) drawSparkles(c, f.sparkle);
  if (f.tap && f.hand) drawTapLines(c, f.hand);
  for (const [x, y, size] of f.z ?? []) drawZ(c, x, y, size);
  if (f.purr !== undefined) drawPurr(c, f.purr);
  if (f.question) drawQuestion(c, f.question[0], f.question[1]);
  return c;
}
/** @param {Frame} f */
function drawAnchors(f) {
  const c = new Canvas(W, H);
  const { x, y } = crownOf(f.head[0], f.head[1]);
  c.set(x, y, MARKER_RGBA.head);
  const b = bodyAnchorOf(f);
  c.set(b.x, b.y, MARKER_RGBA.body);
  return c;
}

/** Hidden hit layer: the head's silhouette, where a click counts as the face. @param {Frame} f */
function drawHit(f) {
  const c = new Canvas(W, H);
  headMask(f.head[0], f.head[1]).forEach((x, y) => c.set(x, y, C.white));
  return c;
}

function main() {
  fs.rmSync(ART + 'companion', { recursive: true, force: true });
  fs.rmSync(ART + 'items', { recursive: true, force: true });

  for (const [tag, frames] of Object.entries(POSES)) {
    frames.forEach((f, i) => {
      drawTorso(f).save(`${ART}companion/torso/${tag}/${i}.png`);
      drawHead(f).save(`${ART}companion/head/${tag}/${i}.png`);
      drawFaceLayer(f).save(`${ART}companion/face/${tag}/${i}.png`);
      const hands = drawArms(f);
      hands.save(`${ART}companion/hands/${tag}/${i}.png`);
      sleeveMask(f, hands).save(`${ART}companion/sleeves/${tag}/${i}.png`);
      drawFx(f).save(`${ART}companion/fx/${tag}/${i}.png`);
      drawAnchors(f).save(`${ART}companion/anchors/${tag}/${i}.png`);
      drawHit(f).save(`${ART}companion/hit/${tag}/${i}.png`);
    });
  }
  drawDesk().save(`${ART}companion/desk/static.png`);
  // the progress board with no room, and the chalk font (written on every board by the app)
  fs.rmSync(ART + 'board', { recursive: true, force: true });
  const plain = drawBoardPlain();
  plain.canvas.save(`${ART}board/plain.png`);
  const font = drawChalkFont();
  font.canvas.save(`${ART}board/chalk-font.png`);

  // timing lives in the config so an artist can change it without code
  const configPath = ART + 'companion.config.json';
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  Object.assign(config, SHEET_LAYOUT);
  config.board = { area: plain.area, chalk: plain.chalk };
  config.chalkFont = { h: font.h, glyphs: font.glyphs };
  config.tags = Object.fromEntries(Object.entries(POSES).map(([tag, fr]) => {
    const own = config.tags?.[tag] ?? {};
    const twin = /** @type {Record<string, string>} */ (TWIN_OF)[tag];
    const { hideDesk: _, ...kept } = twin ? { ...own, loop: config.tags?.[twin]?.loop } : own;
    const hide = fr.some((f) => f.hideDesk) ? { hideDesk: fr.map((f) => !!f.hideDesk) } : {};
    return [tag, { ...kept, durations: fr.map((f) => f.ms), ...hide }];
  }));
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');

  for (const item of drawItems()) {
    const dir = `${ART}items/${item.id}/`;
    for (const [part, p] of Object.entries(item.parts)) {
      // a looping part: one file per frame, <part>.<n>.png
      if ('outs' in p) p.outs.forEach((o, n) => o.save(`${dir}${part}.${n}.png`));
      else p.out.save(`${dir}${part}.png`);
      p.anchors.save(`${dir}${part}.anchors.png`);
    }
    const meta = {
      slot: item.slot, ...(item.keepsHair ? { keepsHair: true } : {}), ...(item.sleeves !== undefined ? { sleeves: item.sleeves } : {}),
      ...(item.loop ? { loop: item.loop } : {}), ...(item.moment ? { moment: item.moment } : {}),
      ...(item.board ? { board: item.board } : {}),
    };
    fs.writeFileSync(`${dir}meta.json`, JSON.stringify(meta, null, 2) + '\n');
  }
  console.log('art generated');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
