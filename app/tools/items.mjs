// Cosmetic items, drawn in code like the companion: on the neutral pose's 64×64 frame (or the
// whole scene for backgrounds), then cropped with their pivot. Facing left, palette colours only.
// Pivots: head / hair / face items = the crown (head anchor), outfits = the body anchor, desk items =
// their bottom-centre pixel (stands on the desk spot), backgrounds = the scene's top-left corner.
import { Canvas } from './png.mjs';
import { MARKER_RGBA } from './palette.mjs';
import { bodyAnchorOf, crownOf } from './shapes.mjs';
import { drawBob, drawCrop, drawFluffy, drawPonytail } from './items/hair.mjs';
import { drawRoomCozy, drawRoomLibrary, drawRoomWorn } from './items/rooms.mjs';
import { drawBoardCozy, drawBoardLibrary, drawBoardWorn } from './items/boards.mjs';
import { drawBookStack, drawDeskLamp, drawPencilCup, drawPlant } from './items/desk.mjs';
import { CAT_LOOP, drawCatFrames, drawMugFrames, MUG_LOOP } from './items/deskAction.mjs';
import { BLAZER_SLEEVES, drawBlazer, drawSweater, drawTee, SWEATER_SLEEVES, TEE_SLEEVES } from './items/outfit.mjs';
import { drawBlushStickers, drawStarGlasses, drawRoundGlasses, drawSquareGlasses } from './items/face.mjs';
import { drawBallCap, drawBeanie, drawGradCap, drawHeadphones } from './items/head.mjs';

/** @typedef {{ out: Canvas, anchors: Canvas } | { outs: Canvas[], anchors: Canvas }} Part a still part, or a looping one (one canvas per frame) */
/**
 * @typedef {{ id: string, slot: string, keepsHair?: boolean, sleeves?: string[] | null, parts: Record<string, Part>,
 *   loop?: number[], moment?: string, board?: { area: { x: number, y: number, w: number, h: number }, chalk: { ink: string, dim: string } } }} Item
 *   loop = frame durations of the looping main part; moment = its companion tag; board = a background's progress board
 *   (its board part, scene-sized) and where the chalk goes
 */

/**
 * Crops to the opaque pixels, grown to include the pivot if it lies outside them (e.g. flat bangs
 * worn under a hat still hang on the crown). The anchors image holds one marker pixel at the pivot.
 * @param {Canvas} canvas @param {{ x: number, y: number }} pivot
 */
export function cropWithPivot(canvas, pivot) {
  const { outs, anchors } = cropFramesWithPivot([canvas], pivot);
  return { out: outs[0], anchors };
}

/**
 * Several same-size frames (an item's idle loop) cropped to the union of their opaque pixels, so one
 * pivot fits every frame. @param {Canvas[]} canvases @param {{ x: number, y: number }} pivot
 */
export function cropFramesWithPivot(canvases, pivot) {
  let x0 = pivot.x, y0 = pivot.y, x1 = pivot.x, y1 = pivot.y;
  for (const canvas of canvases)
    for (let y = 0; y < canvas.h; y++)
      for (let x = 0; x < canvas.w; x++)
        if (canvas.get(x, y)[3] > 0) {
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        }
  const outs = canvases.map((canvas) => {
    const out = new Canvas(x1 - x0 + 1, y1 - y0 + 1);
    out.draw(canvas, -x0, -y0);
    return out;
  });
  const anchors = new Canvas(outs[0].w, outs[0].h);
  anchors.set(pivot.x - x0, pivot.y - y0, MARKER_RGBA.head);
  return { outs, anchors };
}

/** Uncropped (backgrounds): pivot at the top-left. @param {Canvas} canvas */
function whole(canvas) {
  const anchors = new Canvas(canvas.w, canvas.h);
  anchors.set(0, 0, MARKER_RGBA.head);
  return { out: canvas, anchors };
}

/**
 * A background item: the room and its progress board, both scene-sized.
 * @param {string} id @param {Canvas} roomCanvas @param {import('./items/boards.mjs').Board} b @returns {Item}
 */
function room(id, roomCanvas, b) {
  return { id, slot: 'background', board: { area: b.area, chalk: b.chalk }, parts: { main: whole(roomCanvas), board: whole(b.canvas) } };
}

/** Bottom-centre pixel of the opaque area, the pivot for desk items. @param {Canvas} c */
function bottomCentre(c) {
  for (let y = c.h - 1; y >= 0; y--) {
    const xs = [];
    for (let x = 0; x < c.w; x++) if (c.get(x, y)[3] > 0) xs.push(x);
    if (xs.length) return { x: xs[Math.floor((xs.length - 1) / 2)], y };
  }
  throw new Error('empty item');
}

/** @returns {Item[]} */
export function drawItems() {
  const crown = crownOf(0, 0);
  const body = bodyAnchorOf({ head: [0, 0] });
  const head = (/** @type {Canvas} */ c) => cropWithPivot(c, crown);
  const desk = (/** @type {Canvas} */ c) => cropWithPivot(c, bottomCentre(c));
  /** A looping desk item: every frame cropped alike, pivot from frame 0. @param {Canvas[]} fr */
  const deskLoop = (fr) => cropFramesWithPivot(fr, bottomCentre(fr[0]));
  /** @param {Record<string, Canvas | undefined>} parts */
  const hairParts = (parts) => Object.fromEntries(Object.entries(parts).filter(([, c]) => c).map(([k, c]) => [k, head(/** @type {Canvas} */ (c))]));
  return [
    { id: 'hair_crop', slot: 'hair', parts: hairParts(drawCrop()) },
    { id: 'hair_bob', slot: 'hair', parts: hairParts(drawBob()) },
    { id: 'hair_fluffy', slot: 'hair', parts: hairParts(drawFluffy()) },
    { id: 'hair_ponytail', slot: 'hair', parts: hairParts(drawPonytail()) },
    { id: 'beanie', slot: 'head', parts: { main: head(drawBeanie()) } },
    { id: 'ball_cap', slot: 'head', parts: { main: head(drawBallCap()) } },
    { id: 'headphones', slot: 'head', keepsHair: true, parts: { main: head(drawHeadphones()) } },
    { id: 'grad_cap', slot: 'head', parts: { main: head(drawGradCap()) } },
    { id: 'round_glasses', slot: 'face', parts: { main: head(drawRoundGlasses()) } },
    { id: 'ms_perfect', slot: 'face', parts: { main: head(drawStarGlasses()) } },
    { id: 'square_glasses', slot: 'face', parts: { main: head(drawSquareGlasses()) } },
    { id: 'blush_stickers', slot: 'face', parts: { main: head(drawBlushStickers()) } },
    { id: 'tshirt', slot: 'outfit', sleeves: TEE_SLEEVES, parts: { main: cropWithPivot(drawTee(), body) } },
    { id: 'sweater', slot: 'outfit', sleeves: SWEATER_SLEEVES, parts: { main: cropWithPivot(drawSweater(), body) } },
    { id: 'ms_passed_5', slot: 'outfit', sleeves: BLAZER_SLEEVES, parts: { main: cropWithPivot(drawBlazer(), body) } },
    { id: 'pencil_cup', slot: 'deskDecor', parts: { main: desk(drawPencilCup()) } },
    { id: 'desk_lamp', slot: 'deskDecor', parts: { main: desk(drawDeskLamp()) } },
    { id: 'ms_days_7', slot: 'deskDecor', parts: { main: desk(drawPlant()) } },
    { id: 'book_stack', slot: 'deskDecor', parts: { main: desk(drawBookStack()) } },
    { id: 'ms_passed_10', slot: 'deskAction', loop: CAT_LOOP, moment: 'moment_cat', parts: { main: deskLoop(drawCatFrames()) } },
    { id: 'mug', slot: 'deskAction', loop: MUG_LOOP, moment: 'moment_mug', parts: { main: deskLoop(drawMugFrames()) } },
    room('room_worn', drawRoomWorn(), drawBoardWorn()),
    room('room_cozy', drawRoomCozy(), drawBoardCozy()),
    room('ms_passed_25', drawRoomLibrary(), drawBoardLibrary()),
  ];
}
