// Contact sheet for checking: every frame × (bare, the four full looks, the Fancy look, each head item over
// the ponytail), scaled up,
// composed like the renderer (tools/compose.mjs). Wraps every PER_BAND frames into a new band so the
// sheet stays viewable. Background items show only on the light rows, so the dark rows still show the
// edges against a dark desktop.
// Usage: node tools/preview.mjs [scale=4] [out.png]
import os from 'node:os';
import path from 'node:path';
import { Canvas } from './png.mjs';
import { blitScaled, composer, loadSprites } from './compose.mjs';

const s = loadSprites();
const { json: j, items } = s;
const compose = composer(s);
const S = j.frameSize, K = Number(process.argv[2] ?? 4);
const file = process.argv[3] ?? path.join(os.tmpdir(), 'moyus-desk-preview.png');

const LOOKS = [
  ['hair_crop', 'ball_cap', 'round_glasses', 'tshirt', 'pencil_cup', 'room_worn'], // casual (m)
  ['hair_bob', 'beanie', 'blush_stickers', 'tshirt', 'pencil_cup', 'room_worn'], // casual (f)
  ['hair_fluffy', 'headphones', 'square_glasses', 'sweater', 'desk_lamp', 'room_cozy'], // cozy (m)
  ['hair_ponytail', 'square_glasses', 'sweater', 'desk_lamp', 'room_cozy'], // cozy (f)
  ['hair_fluffy', 'grad_cap', 'ms_perfect', 'ms_passed_5', 'ms_days_7', 'book_stack', 'ms_passed_25'], // Fancy (milestones)
];
const heads = Object.keys(items).filter((id) => items[id].slot === 'head');
/** @type {(string[])[]} */
const variants = [[], ...LOOKS, ...heads.map((h) => ['hair_ponytail', h])];
const bgs = [[236, 233, 245, 255], [40, 44, 60, 255]];
const PER_BAND = 24;
const rowsPerBand = variants.length * bgs.length;
const bands = Math.ceil(j.frames.length / PER_BAND);

const out = new Canvas(Math.min(j.frames.length, PER_BAND) * S * K, bands * rowsPerBand * S * K);
j.frames.forEach((/** @type {any} */ _f, /** @type {number} */ i) => {
  const col = i % PER_BAND, band = Math.floor(i / PER_BAND);
  variants.forEach((worn, vi) => bgs.forEach((bg, bi) => {
    const shown = bi === 0 ? worn : worn.filter((id) => items[id].slot !== 'background');
    const row = band * rowsPerBand + vi * bgs.length + bi;
    blitScaled(out, compose(i, shown, bg), col * S * K, row * S * K, K);
  }));
});
out.save(file);
console.log('preview', out.w, out.h, file);
