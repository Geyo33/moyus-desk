// Cosmetic items: slots, the items.json shape, where an item is drawn, and the sleeve recolour.
// Pure (no Pixi): the renderer and the face hit test use these.
import { CHAR_X, SCENE_H } from './scene';
import type { BoardArea } from './chalk';

export type Point = { x: number; y: number };
export type Slot = 'head' | 'hair' | 'face' | 'outfit' | 'deskDecor' | 'deskAction' | 'background';
/** Wardrobe order. */
export const SLOTS: Slot[] = ['head', 'hair', 'face', 'outfit', 'deskDecor', 'deskAction', 'background'];

export type Part = { image: string; w: number; h: number; pivot: Point };
/** A progress chalkboard: scene-sized image (pivot 0,0), its writing area (scene px) and chalk colours (#rrggbb). */
export type BoardInfo = Part & { area: BoardArea; chalk: { ink: string; dim: string } };
/** One entry of items.json. Hair: the main part is the bangs; `underHat` parts replace the ones they list while a head item is worn. */
export type ItemInfo = Part & {
  slot: Slot;
  /** Head items only: hair keeps its full version under it (headphones). */
  keepsHair?: true;
  back?: Part;
  underHat?: { main?: Part; back?: Part };
  /** Outfit sleeve colours (light, mid, shade) as #rrggbb; null = sleeveless. */
  sleeves?: [string, string, string] | null;
  /** Idle loop: one duration (ms) per frame; the image is a horizontal strip of `w`-wide frames. */
  frames?: number[];
  /** Desk action items: the companion tag of its moment. */
  moment?: string;
  /** Backgrounds: the room's progress board. */
  board?: BoardInfo;
};
export type Spots = { deskDecor: Point; deskAction: Point };

/** Which loop frame shows at wall-clock time `nowMs` (any number; no state to reset). */
export function loopFrame(frames: number[], nowMs: number): number {
  const total = frames.reduce((a, b) => a + b, 0);
  if (frames.length < 2 || total <= 0) return 0;
  let t = ((nowMs % total) + total) % total;
  for (let i = 0; i < frames.length; i++) {
    if (t < frames[i]) return i;
    t -= frames[i];
  }
  return 0;
}

/** What to put on in every slot: an id the sprites don't know, or of another slot, gives null (bare). */
export function dressPlan(worn: Partial<Record<Slot, string>>, known: Record<string, ItemInfo>): Record<Slot, string | null> {
  return Object.fromEntries(
    SLOTS.map((slot) => {
      const id = worn[slot];
      return [slot, id && known[id]?.slot === slot ? id : null];
    }),
  ) as Record<Slot, string | null>;
}

/** Hair switches to its "under a hat" parts: a known head item is worn and it doesn't keep hair. */
export function hairUnderHat(worn: Partial<Record<Slot, string>>, known: Record<string, ItemInfo>): boolean {
  const head = worn.head ? known[worn.head] : undefined;
  return !!head && head.slot === 'head' && !head.keepsHair;
}

/** The point an item's pivot lands on in this frame (frame coordinates). */
export function anchorFor(slot: Slot, frame: { anchors: Record<string, Point> }, spots: Spots): Point {
  switch (slot) {
    case 'head':
    case 'hair':
    case 'face':
      return frame.anchors.head;
    case 'outfit':
      return frame.anchors.body;
    case 'deskDecor':
    case 'deskAction':
      return spots[slot];
    case 'background':
      return { x: -CHAR_X, y: -(SCENE_H - 64) }; // the scene's top-left corner
  }
}

/** Top-left of a part in frame coordinates: its pivot on the slot's anchor. */
export function placeItem(part: Part, slot: Slot, frame: { anchors: Record<string, Point> }, spots: Spots): Point {
  const a = anchorFor(slot, frame, spots);
  return { x: a.x - part.pivot.x, y: a.y - part.pivot.y };
}

export type Rgb = [number, number, number];
export function hexRgb(h: string): Rgb {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A copy of RGBA `data` with every pixel exactly `from[i]` (any alpha > 0) turned into `to[i]`. */
export function recolour(data: Uint8ClampedArray, from: Rgb[], to: Rgb[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const k = from.findIndex(([r, g, b]) => out[i] === r && out[i + 1] === g && out[i + 2] === b);
    if (k >= 0) [out[i], out[i + 1], out[i + 2]] = to[k];
  }
  return out;
}

/** The sleeve mask's shade colours in the sheet (palette skin, grey1, grey2 = light, mid, shade). */
export const SLEEVE_MASK: [string, string, string] = ['#efedea', '#dcd8d3', '#c2bcb5'];
