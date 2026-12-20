// Card thumbnails: an item's parts laid out in one box (hair: back part behind the bangs). Pure.
import type { ItemInfo, Part } from '../companion/items';

/** w × h = one frame; stripW = the image's full width (a looping item's strip of frames, else w). */
export type ThumbPart = { image: string; x: number; y: number; w: number; h: number; stripW: number };

/** Parts in drawing order, placed so their pivots meet, the box starting at 0,0. */
export function thumbParts(info: ItemInfo): ThumbPart[] {
  const parts: (Part & { frames?: number[] })[] = info.back ? [info.back, info] : [info];
  const minX = Math.min(...parts.map((p) => -p.pivot.x));
  const minY = Math.min(...parts.map((p) => -p.pivot.y));
  return parts.map((p) => ({ image: p.image, x: -p.pivot.x - minX, y: -p.pivot.y - minY, w: p.w, h: p.h, stripW: p.w * (p.frames?.length || 1) }));
}

export function boxOf(parts: ThumbPart[]): { w: number; h: number } {
  return { w: Math.max(...parts.map((p) => p.x + p.w)), h: Math.max(...parts.map((p) => p.y + p.h)) };
}

/** CSS px per sprite px for thumbnails: about 2, rounded so each sprite px is a whole number of screen px. */
export function thumbScale(dpr: number): number {
  return Math.max(1, Math.round(2 * dpr)) / dpr;
}
