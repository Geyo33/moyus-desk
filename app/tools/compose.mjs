// Composes one 64×64 cell (a frame with worn items) in the sheet's draw order, like the renderer:
// sleeves recoloured from the mask, hair under a head item uses its hat versions unless the head item
// keeps hair. Used by the contact sheet (preview.mjs) and the batch review images (look.mjs).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Canvas } from './png.mjs';
import { C } from './palette.mjs';
import { CHAR_X, SCENE_H } from './layout.mjs';

export const SPRITES = fileURLToPath(new URL('../static/sprites/', import.meta.url));

const LAYER = { head: ['item:head'], hair: ['item:bangs', 'item:hairBack'], face: ['item:face'], outfit: ['item:outfit'], deskDecor: ['item:deskDecor'], deskAction: ['item:deskAction'], background: ['item:background'] };
const hex = (/** @type {number[]} */ c) => c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
const MASK = [C.skin, C.grey1, C.grey2].map(hex);

/**
 * Same rule as `hairUnderHat` in src/lib/companion/items.ts.
 * @param {Record<string, any>} bySlot worn item info by slot
 */
export const hairUnderHat = (bySlot) => !!bySlot.head && !bySlot.head.keepsHair;

/** Loads the built sheet and items from static/sprites. */
export function loadSprites(dir = SPRITES) {
  const json = JSON.parse(fs.readFileSync(dir + 'companion.json', 'utf8'));
  /** @type {Record<string, any>} */
  const items = JSON.parse(fs.readFileSync(dir + 'items.json', 'utf8'));
  const sheet = Canvas.load(dir + 'companion.png');
  const img = Object.fromEntries(
    Object.values(items).flatMap((it) => [it, it.back, it.underHat?.main, it.underHat?.back]).filter(Boolean).map((p) => [p.image, Canvas.load(dir + p.image)]),
  );
  return { json, items, sheet, img };
}

/**
 * Frame n (default 0) of a looping part's strip; a still part as is.
 * @param {Canvas} strip @param {{ w: number, h: number }} part @param {number} [n]
 */
export function frameOf(strip, part, n = 0) {
  if (strip.w === part.w) return strip;
  const c = new Canvas(part.w, part.h);
  c.draw(strip, -n * part.w, 0);
  return c;
}

/** @param {ReturnType<typeof loadSprites>} s */
export function composer(s) {
  const { json: j, items, sheet, img } = s;
  const S = j.frameSize;
  /** Layer cells per frame, cropped once. @type {Map<string, Canvas>} */
  const cells = new Map();
  /** @param {number} i @param {string} g */
  const crop = (i, g) => {
    const k = `${i}:${g}`;
    let c = cells.get(k);
    if (!c) {
      const f = j.frames[i];
      c = new Canvas(S, S);
      c.draw(sheet, -f.cells[g].x, -f.cells[g].y);
      cells.set(k, c);
    }
    return c;
  };
  /** @param {any} f @param {string} slot */
  const anchor = (f, slot) =>
    slot === 'outfit' ? f.anchors.body : slot === 'deskDecor' || slot === 'deskAction' ? j.spots[slot] : slot === 'background' ? { x: -CHAR_X, y: -(SCENE_H - 64) } : f.anchors.head;

  /**
   * @param {number} i frame index
   * @param {string[]} worn item ids (one per slot)
   * @param {number[] | null} bg plain RGBA fill behind everything, or null (transparent)
   * @param {number} [loopAt] which loop frame looping items show
   */
  return function compose(i, worn, bg, loopAt = 0) {
    const f = j.frames[i];
    const cell = new Canvas(S, S);
    if (bg) for (let k = 0; k < S * S; k++) cell.data.set(bg, k * 4);
    const bySlot = Object.fromEntries(worn.map((id) => {
      if (!items[id]) throw new Error(`unknown item ${id}`);
      return [items[id].slot, items[id]];
    }));
    const under = hairUnderHat(bySlot);
    for (const name of j.drawOrder) {
      if (!name.startsWith('item:')) {
        if (!j.groups.includes(name)) continue; // board and chalk: scene layers (look.mjs --scene draws them)
        if (name !== 'sleeves') { cell.draw(crop(i, name)); continue; }
        const sl = bySlot.outfit?.sleeves;
        if (!sl) continue;
        const m = crop(i, 'sleeves');
        const to = sl.map((/** @type {string} */ h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)).concat(255));
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const p = m.get(x, y); if (p[3]) cell.set(x, y, to[MASK.indexOf(hex(p))] ?? p); }
        continue;
      }
      for (const [slot, layers] of Object.entries(LAYER)) {
        const it = bySlot[slot];
        if (!it || !layers.includes(name)) continue;
        if (slot === 'deskAction' && f.hideDesk) continue; // the moment draws it in hand
        const u = under && slot === 'hair';
        const part = name === 'item:hairBack' ? (u && it.underHat?.back) || it.back : (u && it.underHat?.main) || it;
        if (!part) continue;
        const a = anchor(f, slot);
        const n = part === it && it.frames ? loopAt % it.frames.length : 0;
        cell.draw(frameOf(img[part.image], part, n), a.x - part.pivot.x, a.y - part.pivot.y);
      }
    }
    return cell;
  };
}

/** Copies `src` scaled by k into `out` at (ox, oy), nearest-neighbour, whole rows at a time.
 * @param {Canvas} out @param {Canvas} src @param {number} ox @param {number} oy @param {number} k */
export function blitScaled(out, src, ox, oy, k) {
  const row = new Uint8Array(src.w * k * 4);
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const p = src.data.subarray((y * src.w + x) * 4, (y * src.w + x) * 4 + 4);
      for (let d = 0; d < k; d++) row.set(p, (x * k + d) * 4);
    }
    for (let d = 0; d < k; d++) {
      const ty = oy + y * k + d;
      if (ty < 0 || ty >= out.h) continue;
      out.data.set(row, (ty * out.w + ox) * 4);
    }
  }
}
