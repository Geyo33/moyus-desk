// Is a click on the companion's face? Pure: sprite-pixel geometry only.
import { CHAR_X, SCENE_H } from './scene';
import type { Point } from './items';

export type Rect = { x: number; y: number; w: number; h: number };
/** A worn item part where it's drawn now, with one alpha byte per pixel (row-major, w × h). */
export type ItemHit = Rect & { alpha: Uint8Array };

const inRect = (p: Point, r: Rect) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

const onItem = (p: Point, r: ItemHit) => inRect(p, r) && r.alpha[(p.y - r.y) * r.w + (p.x - r.x)] > 0;

/** Inside a rect (a desk item where it stands); no rect never hits. */
export function hitRect(p: Point, r: Rect | null): boolean {
  return !!r && inRect(p, r);
}

/** Inside the ellipse inscribed in the face box (pixel centres), or on a visible pixel of a worn head item, bangs or face item. */
export function hitFace(p: Point, face: Rect | undefined, items: ItemHit[]): boolean {
  if (items.some((r) => onItem(p, r))) return true;
  if (!face) return false;
  const nx = (p.x + 0.5 - (face.x + face.w / 2)) / (face.w / 2);
  const ny = (p.y + 0.5 - (face.y + face.h / 2)) / (face.h / 2);
  return nx * nx + ny * ny <= 1;
}

/** A CSS point → the sprite pixel inside the companion's 64×64 frame (can be outside it). */
export function toSprite(clientX: number, clientY: number, sceneLeftCss: number, sceneTopCss: number, pxCss: number): Point {
  return {
    x: Math.floor((clientX - sceneLeftCss) / pxCss) - CHAR_X,
    y: Math.floor((clientY - sceneTopCss) / pxCss) - (SCENE_H - 64),
  };
}
