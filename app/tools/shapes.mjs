// Companion geometry in screen space (facing left, light from the top left), 64×64 frame.
// Ported from the first companion mockup (refHead, draw, deskSlim, openBook).
import { Canvas, Mask } from './png.mjs';
import { C } from './palette.mjs';
import { DESK_TOP, SPINE_X } from './layout.mjs';
import { drawDiploma, drawEnvelope, drawMarks, drawPage, drawPencil, ENVELOPE_AT } from './props.mjs';
import { drawCatPetted, drawMugHeld, drawMugOnDesk } from './items/deskAction.mjs';

/**
 * @typedef {{ head: number[], torso?: number, hand?: number[], far?: number[], prop?: 'pencil' | 'pencilFront' | 'diploma' | 'mug' | 'mugDesk' | 'cat', elbow?: number[], turn?: number, cat?: { tail?: number, shut?: boolean }, steam?: number, page?: number, marks?: number[][], envelope?: boolean }} Pose
 * head = [dx, dy] whole px; hand / far = near / far hand centre [x, y]; prop held in the near hand (steam = the mug's steam frame);
 * page = page-turn step 1–3; marks = pencil marks on the page; envelope = the envelope on the desk (waiting).
 */

const S = 64;
/** Slightly square head: superellipse exponent p; radii already include the mockup's +0.5. */
export const HEAD = { cx: 33, cy: 24, rx: 14.5, ry: 13, p: 2.5 };
export const TORSO = { cx: 35, cy: 44, rx: 7, ry: 9 };
export { DESK_TOP };
const ARM = [2.4, 2]; // radius at the shoulder, at the hand
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** @param {(x: number, y: number) => boolean} fn */
function maskOf(fn) {
  const m = new Mask(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (fn(x, y)) m.add(x, y);
  return m;
}

/** The head's silhouette, shifted by the pose's head offset. @param {number} dx @param {number} dy */
export function headMask(dx = 0, dy = 0) {
  const { cx, cy, rx, ry, p } = HEAD;
  return maskOf((x, y) => {
    const ny = (y + 0.5 - cy - dy) / ry;
    if (Math.abs(ny) > 1) return false;
    // below the centre the jaw narrows a little and leans the way the companion faces
    const w = rx * Math.pow(1 - Math.pow(Math.abs(ny), p), 1 / p) * (ny > 0 ? 1 - 0.1 * ny : 1);
    const c = cx + dx - 0.8 * Math.max(0, ny);
    return Math.abs(x + 0.5 - c) <= w;
  });
}

/** Top-centre pixel of the head: where a hat's pivot goes. @param {number} dx @param {number} dy */
export function crownOf(dx = 0, dy = 0) {
  const m = headMask(dx, dy);
  for (let y = 0; y < S; y++) {
    const xs = [];
    for (let x = 0; x < S; x++) if (m.has(x, y)) xs.push(x);
    if (xs.length) return { x: xs[Math.floor((xs.length - 1) / 2)], y };
  }
  throw new Error('empty head');
}

/** @param {Pose} pose */
function torsoOf(pose) {
  return { ...TORSO, cy: TORSO.cy + (pose.torso ?? 0) };
}
/** @param {Pose} pose */
function torsoMask(pose) {
  const t = torsoOf(pose);
  return new Mask(S, S).ellipse(t.cx, t.cy, t.rx, t.ry);
}

/** Top centre of the torso: where an outfit's pivot goes. @param {Pose} pose */
export function bodyAnchorOf(pose) {
  return { x: TORSO.cx, y: TORSO.cy - TORSO.ry + (pose.torso ?? 0) };
}

/** Torso alone (its own layer group, so hair can go behind it and an outfit over it). @param {Pose} pose */
export function drawTorso(pose) {
  const c = new Canvas(S, S);
  const [dx, dy] = pose.head;
  const t = torsoOf(pose);
  const hx = HEAD.cx + dx, hy = HEAD.cy + dy, hrx = HEAD.rx - 0.5, hry = HEAD.ry - 0.5;
  torsoMask(pose).paint(c, C.outline, (x, y) => {
    if (y < hy + hry + 1.5 && Math.abs(x + 0.5 - hx + 1) < hrx * 0.45) return C.grey2; // under the chin
    const nx = (x + 0.5 - t.cx) / t.rx, ny = (y + 0.5 - t.cy) / t.ry;
    return nx > 0.55 ? C.grey2 : nx > 0.15 || ny > 0.5 ? C.grey1 : C.skin;
  });
  return c;
}

/** The head (the face goes on top in the same group). @param {Pose} pose */
export function drawHead(pose) {
  const c = new Canvas(S, S);
  const [dx, dy] = pose.head;
  const hx = HEAD.cx + dx, hy = HEAD.cy + dy, hrx = HEAD.rx - 0.5, hry = HEAD.ry - 0.5;
  headMask(dx, dy).paint(c, C.outline, (x, y) => {
    const s = ((x + 0.5 - hx) / hrx) * 0.55 + ((y + 0.5 - hy) / hry) * 0.75;
    return s > 0.95 ? C.grey3 : s > 0.62 ? C.grey2 : s > 0.3 ? C.grey1 : C.skin;
  });
  c.set(Math.floor(hx - hrx * 0.45), Math.floor(hy - hry * 0.6), C.white); // highlight
  return c;
}

/** Shoulders, hands and arm masks for a pose. @param {Pose} pose */
function armsOf(pose) {
  const t = torsoOf(pose);
  const fs = [t.cx - t.rx * 0.55, t.cy - t.ry * 0.45], fh = pose.far ?? [t.cx - t.rx - 4, DESK_TOP + 1.5];
  const far = new Mask(S, S).taper(fs[0], fs[1], ARM[0], fh[0], fh[1], ARM[1]);
  const farHand = new Mask(S, S).ellipse(fh[0], fh[1], ARM[1] + 1, ARM[1] + 0.7);
  const nh = pose.hand ?? [t.cx + 1, DESK_TOP + 2];
  const ns = [t.cx + t.rx * 0.5, t.cy - t.ry * 0.4];
  const nearArm = new Mask(S, S);
  if (pose.elbow) {
    const [ex, ey] = pose.elbow, er = (ARM[0] + ARM[1]) / 2;
    new Mask(S, S).taper(ns[0], ns[1], ARM[0], ex, ey, er).forEach((x, y) => nearArm.add(x, y));
    new Mask(S, S).taper(ex, ey, er, nh[0], nh[1], ARM[1]).forEach((x, y) => nearArm.add(x, y));
  } else new Mask(S, S).taper(ns[0], ns[1], ARM[0], nh[0], nh[1], ARM[1]).forEach((x, y) => nearArm.add(x, y));
  const nearHand = new Mask(S, S).ellipse(nh[0], nh[1], ARM[1] + 1.6, ARM[1] + 1.6);
  return { t, fh, far, farHand, nh, ns, nearArm, nearHand };
}

/** Far arm (from behind the torso) and near arm (in front, no line at the shoulder). @param {Pose} pose */
export function drawArms(pose) {
  const c = new Canvas(S, S);
  const torso = torsoMask(pose);
  const { far, farHand, nh, ns, nearArm, nearHand } = armsOf(pose);
  far.forEach((x, y) => {
    if (torso.has(x, y) && y < DESK_TOP) return;
    c.set(x, y, far.isEdge(x, y) ? C.outline : C.grey1);
  });
  farHand.paint(c, C.outline, () => C.grey1);

  // page, marks and prop sit under the near arm, so the hand covers the prop's middle
  if (pose.envelope) drawEnvelope(c, ENVELOPE_AT);
  if (pose.page) drawPage(c, pose.page);
  if (pose.marks) drawMarks(c, pose.marks);
  if (pose.prop === 'pencil') drawPencil(c, nh, pose.turn ?? 0);
  if (pose.prop === 'diploma') drawDiploma(c, nh);
  if (pose.prop === 'cat') drawCatPetted(c, pose.cat ?? {}); // under the hand stroking its back

  const near = new Mask(S, S);
  nearArm.forEach((x, y) => near.add(x, y));
  nearHand.forEach((x, y) => near.add(x, y));
  near.forEach((x, y) => {
    const out = (/** @type {number} */ a, /** @type {number} */ b) => !near.has(a, b) && !torso.has(a, b);
    const unionEdge = N4.some(([ox, oy]) => out(x + ox, y + oy));
    const armEdge = near.isEdge(x, y);
    const atShoulder = Math.hypot(x + 0.5 - ns[0], y + 0.5 - ns[1]) < ARM[0] + 2.5;
    c.set(x, y, unionEdge || (armEdge && !atShoulder) ? C.outline : !near.has(x - 1, y) ? C.skin : C.grey1);
  });
  // the mug is held up in front of the arm (behind it, the arm would hide it)
  if (pose.prop === 'pencilFront') drawPencil(c, nh, pose.turn ?? 0, true);
  if (pose.prop === 'mug') drawMugHeld(c, nh, pose.steam);
  if (pose.prop === 'mugDesk') drawMugOnDesk(c, pose.steam);
  return c;
}

/**
 * Sleeve mask: the arm pixels an outfit's sleeves recolour, read from the finished hands layer so it
 * only covers arm that is really visible (not the bare hands, not props over the arm, not the far arm
 * behind the torso). Encoded in three greys: skin = light, grey1 = mid, grey2 = shade (bottom edge).
 * @param {Pose} pose @param {Canvas} hands
 */
export function sleeveMask(pose, hands) {
  const c = new Canvas(S, S);
  const { far, farHand, nearArm, nearHand } = armsOf(pose);
  const same = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if (!far.has(x, y) && !nearArm.has(x, y)) continue;
      if (farHand.has(x, y) || nearHand.has(x, y)) continue;
      const p = hands.get(x, y);
      if (!same(p, C.skin) && !same(p, C.grey1)) continue;
      const below = hands.get(x, y + 1);
      c.set(x, y, same(p, C.skin) ? C.skin : below[3] === 0 || same(below, C.outline) ? C.grey2 : C.grey1);
    }
  return c;
}

/** Slim desk (top, front with a drawer, right side) and the open book. */
export function drawDesk() {
  const c = new Canvas(S, S);
  const d = DESK_TOP;
  new Mask(S, S).polygon([[56, d + 4], [62, d], [62, 64], [56, 64]]).paint(c, C.outline, (x, y) => (y > d + 12 ? C.wood4 : C.wood3));
  new Mask(S, S).polygon([[1, d + 4], [56, d + 4], [56, 64], [1, 64]]).paint(c, C.outline, (x, y) => (y === d + 5 ? C.wood3 : C.wood2));
  new Mask(S, S).rect(20, d + 8, 40, d + 13).paint(c, C.wood4, (x, y) => (y === d + 9 ? C.wood3 : C.wood2));
  for (const x of [29, 30, 31]) c.set(x, d + 11, C.gold);
  new Mask(S, S).polygon([[7, d], [62, d], [56, d + 4.5], [1, d + 4.5]]).paint(c, C.outline, (x, y) => (y === d + 1 ? C.paper2 : C.wood1));
  const bx = SPINE_X;
  new Mask(S, S)
    .polygon([[bx - 10, d + 3.5], [bx - 8, d - 1], [bx, d - 1.5], [bx + 8, d - 1], [bx + 9, d + 3.5], [bx, d + 3]])
    .paint(c, C.outline, (x, y) => {
      if (x === bx) return C.paper2;
      if ((y === d || y === d + 2) && Math.abs(x - bx) > 2 && Math.abs(x - bx) < 7) return C.grey2; // text lines
      return C.paper1;
    });
  return c;
}
