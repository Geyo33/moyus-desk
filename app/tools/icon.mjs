// App icon: a fish (摸鱼, "touch fish": slacking off, the companion's name), drawn natively at 16,
// 20, 24 and 32 px so every size stays sharp; bigger sizes are whole-number scales of those.
// Writes the Windows icon (ICO with PNG entries), the bundle PNGs, the tray sizes and the favicon.
// Usage: node tools/icon.mjs            (writes the files; part of `npm run art`)
//        node tools/icon.mjs --review [--out file.html]   (a review page: taskbars, tray, zooms)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Canvas, Mask } from './png.mjs';
import { C } from './palette.mjs';
import { blitScaled } from './compose.mjs';

const APP = fileURLToPath(new URL('../', import.meta.url));
/** Sizes in the ICO, as Windows asks for them at 100–200 % scaling. */
export const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
export const TRAY_SIZES = [16, 20, 24, 32];

/**
 * The fish, facing left like Moyu: teal body, cream belly, navy tail and gill line, outlined.
 * @param {16 | 20 | 24 | 32} n
 */
export function drawFish(n) {
  const c = new Canvas(n, n);
  const s = n / 16;
  const cy = n / 2; // symmetric rows: no stray pixel on the back
  const bx = 6 * s; // body centre
  const m = new Mask(n, n).ellipse(bx, cy, 5.9 * s, 4.3 * s);
  // forked tail: from the body's back to two tips, with a notch between them
  new Mask(n, n).polygon([[10 * s, cy - 1.2 * s], [15.9 * s, cy - 4.6 * s], [14.2 * s, cy], [15.9 * s, cy + 4.6 * s], [10 * s, cy + 1.2 * s]]).forEach((x, y) => m.add(x, y));
  // drop lone tip pixels (one neighbour or none): they read as dirt at small sizes
  const lone = /** @type {[number, number][]} */ ([]);
  m.forEach((x, y) => {
    const k = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => m.has(x + dx, y + dy)).length;
    if (k <= 1) lone.push([x, y]);
  });
  lone.forEach(([x, y]) => m.remove(x, y));
  const tail = 11 * s;
  m.paint(c, C.outline, (x, y) => (x + 0.5 > tail ? C.navy1 : y + 0.5 > cy + 1 * s ? C.paper1 : C.teal));
  // eye: 1 px at 16; 2×2 with a white glint from 24 up
  const ex = Math.round(3 * s), ey = n < 24 ? cy - 1 : Math.round(cy - 1.6 * s);
  if (n < 24) c.set(ex, ey, C.outline);
  else {
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) c.set(ex + i, ey + j, C.outline);
    c.set(ex, ey, C.white);
  }
  // gill: a short arc behind the eye, teal part only, from 24 up
  if (n >= 24) {
    const gx = Math.round(6.2 * s);
    for (let y = Math.round(cy - 2.4 * s); y <= Math.round(cy + 0.8 * s); y++) {
      const t = (y - (cy - 0.8 * s)) / (1.6 * s);
      c.set(gx + Math.round(-0.9 * s * (1 - t * t)), y, C.navy1);
    }
  }
  return c;
}

/** `src` scaled by k at (off, off) on an n×n canvas. @param {Canvas} src @param {number} n @param {number} k @param {number} [off] */
function scaled(src, n, k, off = 0) {
  const out = new Canvas(n, n);
  const big = new Canvas(src.w * k, src.h * k);
  blitScaled(big, src, 0, 0, k);
  out.draw(big, off, off);
  return out;
}

/** Every size the app ships, by pixel size. @returns {Map<number, Canvas>} */
export function iconSizes() {
  // 20 is drawn too (125 % scaling): the 16 with a margin looked small in the tray
  const [f16, f20, f24, f32] = [drawFish(16), drawFish(20), drawFish(24), drawFish(32)];
  return new Map([
    [16, f16], [20, f20], [24, f24], [32, f32], [40, scaled(f20, 40, 2)],
    [48, scaled(f24, 48, 2)], [64, scaled(f32, 64, 2)], [128, scaled(f32, 128, 4)], [256, scaled(f32, 256, 8)], [512, scaled(f32, 512, 16)],
  ]);
}

/** @param {Canvas} c */
const png = (c) => c.toPng();

/**
 * An ICO file whose entries are PNGs (Windows Vista and later read these at every size).
 * @param {{ size: number, png: Buffer }[]} entries
 */
export function writeIco(entries) {
  const head = Buffer.alloc(6 + entries.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, png: data }, i) => {
    const e = 6 + i * 16;
    head[e] = size >= 256 ? 0 : size;
    head[e + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, e + 4); // colour planes
    head.writeUInt16LE(32, e + 6); // bits per pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.png)]);
}

/** @param {string} file @param {Buffer} data */
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function main() {
  const sizes = iconSizes();
  const at = (/** @type {number} */ n) => /** @type {Canvas} */ (sizes.get(n));
  const icons = path.join(APP, 'src-tauri/icons');
  write(path.join(icons, 'icon.ico'), writeIco(ICO_SIZES.map((n) => ({ size: n, png: png(at(n)) }))));
  write(path.join(icons, '32x32.png'), png(at(32)));
  write(path.join(icons, '128x128.png'), png(at(128)));
  write(path.join(icons, '128x128@2x.png'), png(at(256)));
  write(path.join(icons, 'icon.png'), png(at(512)));
  for (const n of TRAY_SIZES) write(path.join(icons, `tray/${n}.png`), png(at(n)));
  write(path.join(APP, 'static/favicon.png'), png(at(32)));
  console.log('icons written');
}

/** The review page: each size on light and dark taskbars, the tray, and zooms. @param {string} file */
function review(file) {
  const dir = path.dirname(file);
  const sizes = iconSizes();
  const src = (/** @type {number} */ n) => {
    const name = `icon-${n}.png`;
    write(path.join(dir, name), png(/** @type {Canvas} */ (sizes.get(n))));
    return name;
  };
  const img = (/** @type {number} */ n, z = 1) => `<img src="${src(n)}" width="${n * z}" height="${n * z}">`;
  const other = `<span style="display:inline-block;width:16px;height:16px;margin:4px;background:#5a8cdc"></span>`;
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Moyu's Desk icon</title>
<style>body{font:14px system-ui;margin:24px;background:#f4f2f8;color:#222}img{image-rendering:pixelated;vertical-align:middle;margin:0 6px}
.bar{display:inline-flex;align-items:center;gap:8px;padding:4px 12px;height:40px;margin:4px 0}.dark{background:#202020;color:#ddd}.light{background:#f0f0f0}</style>
<h1>Moyu's Desk icon</h1>
<h2>Real sizes</h2>
<div class="bar light">${ICO_SIZES.map((n) => img(n)).join('')}</div><br>
<div class="bar dark">${ICO_SIZES.map((n) => img(n)).join('')}</div>
<h2>Taskbar (24 px) and tray (16 px)</h2>
<div class="bar dark">${other}${img(24)}${other}<span style="width:80px"></span>^ ${img(16)} <small>ENG 14:32</small></div><br>
<div class="bar light">${other}${img(24)}${other}<span style="width:80px"></span>^ ${img(16)} <small>ENG 14:32</small></div>
<h2>Drawn sizes, zoomed</h2>
${img(16, 8)}${img(24, 8)}${img(32, 8)}
<h2>256</h2>${img(256)}
`);
  console.log(`review page: ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.includes('--review')) {
    const i = args.indexOf('--out');
    review(i >= 0 ? args[i + 1] : path.join(os.tmpdir(), 'moyus-desk-icon', 'index.html'));
  } else main();
}
