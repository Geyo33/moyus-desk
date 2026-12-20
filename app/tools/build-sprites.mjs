// Builds the runtime sprite files from the layer exports. Works with any editor that can
// export PNG frames: put each layer's frames in art/companion/<layer>/<tag>/<n>.png
// (or one art/companion/<layer>/static.png for a layer that never changes).
//
// Output (static/sprites/):
//   companion.png   – one row per frame, one 64×64 cell per group (torso, head, desk, front, sleeves, fx);
//                     the rows wrap into a new column every 4096 px, so the texture stays loadable on any GPU
//   companion.json  – cells, per-frame anchors read from the `anchors` layer, tags + timings
//   items/<id>[.<part>].png + items.json – every cosmetic item with its pivot(s) and slot
// Also writes art/palette.gpl and art/palette.hex from tools/palette.mjs.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Canvas } from './png.mjs';
import { PALETTE, MARKERS } from './palette.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ART = ROOT + 'art/';
const OUT = ROOT + 'static/sprites/';
const cfg = JSON.parse(fs.readFileSync(ART + 'companion.config.json', 'utf8'));
const S = cfg.frameSize;
const errors = [];
const warnings = [];

// ---- palette files ----
fs.writeFileSync(
  ART + 'palette.gpl',
  ['GIMP Palette', "Name: Moyu's Desk", 'Columns: 8', '#',
    ...PALETTE.map(([n, h]) => {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${n}`;
    })].join('\n') + '\n',
);
fs.writeFileSync(ART + 'palette.hex', PALETTE.map(([, h]) => h).join('\n') + '\n');

const allowed = new Set(PALETTE.map(([, h]) => h));
const hex = (c) => c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

function checkPalette(canvas, where) {
  const bad = new Map();
  for (let y = 0; y < canvas.h; y++)
    for (let x = 0; x < canvas.w; x++) {
      const c = canvas.get(x, y);
      if (c[3] === 0) continue;
      if (c[3] !== 255) bad.set('semi-transparent', (bad.get('semi-transparent') ?? 0) + 1);
      else if (!allowed.has(hex(c))) bad.set('#' + hex(c), (bad.get('#' + hex(c)) ?? 0) + 1);
    }
  for (const [col, n] of bad) warnings.push(`${where}: ${n} px of ${col} (not in the palette)`);
}

function readAnchors(canvas, where) {
  const found = {};
  for (let y = 0; y < canvas.h; y++)
    for (let x = 0; x < canvas.w; x++) {
      const c = canvas.get(x, y);
      if (c[3] === 0) continue;
      const name = MARKERS[hex(c)];
      if (!name) { errors.push(`${where}: pixel #${hex(c)} at ${x},${y} is not a marker colour`); continue; }
      if (found[name]) errors.push(`${where}: more than one "${name}" marker`);
      found[name] = { x, y };
    }
  return found;
}

function layerFrame(layer, tag, i) {
  const dir = `${ART}companion/${layer}/`;
  if (fs.existsSync(dir + 'static.png')) return Canvas.load(dir + 'static.png');
  const f = `${dir}${tag}/${i}.png`;
  if (!fs.existsSync(f)) { errors.push(`missing ${layer}/${tag}/${i}.png`); return new Canvas(S, S); }
  return Canvas.load(f);
}

/** Bounding box of the opaque pixels, or null when there are none. @param {Canvas} c */
function opaqueBox(c) {
  let x0 = c.w, y0 = c.h, x1 = -1, y1 = -1;
  for (let y = 0; y < c.h; y++)
    for (let x = 0; x < c.w; x++)
      if (c.get(x, y)[3] > 0) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---- companion ----
const groupNames = Object.keys(cfg.groups);
const tagNames = Object.keys(cfg.tags);
const frames = [];
const tags = {};
for (const tag of tagNames) {
  const dir = `${ART}companion/anchors/${tag}/`;
  if (!fs.existsSync(dir)) { errors.push(`tag "${tag}" has no anchors/${tag}/ folder`); continue; }
  const count = fs.readdirSync(dir).filter((f) => /^\d+\.png$/.test(f)).length;
  const durations = cfg.tags[tag].durations ?? [];
  if (durations.length !== count) warnings.push(`${tag}: ${count} frames but ${durations.length} durations (missing ones use 150 ms)`);
  tags[tag] = {
    from: frames.length, to: frames.length + count - 1,
    durations: Array.from({ length: count }, (_, i) => durations[i] ?? 150),
    loop: !!cfg.tags[tag].loop, next: cfg.tags[tag].next ?? null,
  };
  for (let i = 0; i < count; i++) {
    const cells = {};
    for (const g of groupNames) {
      const cell = new Canvas(S, S);
      for (const layer of cfg.groups[g]) {
        const lf = layerFrame(layer, tag, i);
        if (lf.w !== S || lf.h !== S) errors.push(`${layer}/${tag}/${i}: ${lf.w}×${lf.h}, expected ${S}×${S}`);
        checkPalette(lf, `${layer}/${tag}/${i}`);
        cell.draw(lf);
      }
      cells[g] = cell;
    }
    const anchors = readAnchors(Canvas.load(`${dir}${i}.png`), `anchors/${tag}/${i}`);
    for (const name of cfg.anchors)
      if (!anchors[name]) errors.push(`anchors/${tag}/${i}: no "${name}" marker`);
    // Optional hidden "hit" layer: its opaque pixels are where a click counts as the face.
    const hitFile = `${ART}companion/hit/${tag}/${i}.png`;
    const face = fs.existsSync(hitFile) ? opaqueBox(Canvas.load(hitFile)) : null;
    const hideDesk = !!cfg.tags[tag].hideDesk?.[i];
    frames.push({ tag, i, cells, anchors, face, hideDesk });
  }
}

// Rows wrap into columns at 4096 px: one texture, and every GPU takes 4096 (8192 fails on older ones).
const ROWS = Math.floor(4096 / S);
const COLS = Math.ceil(frames.length / ROWS);
const sheet = new Canvas(S * groupNames.length * COLS, S * Math.min(frames.length, ROWS));
if (sheet.w > 4096 || sheet.h > 4096) errors.push(`companion.png would be ${sheet.w}×${sheet.h}: over 4096, too big for some GPUs`);
const json = {
  format: 'moyus-desk/sprite',
  version: 2,
  image: 'companion.png',
  frameSize: S,
  groups: groupNames,
  drawOrder: cfg.drawOrder,
  spots: cfg.spots,
  tags,
  frames: frames.map((f, n) => {
    const cells = {};
    const x0 = Math.floor(n / ROWS) * S * groupNames.length, y = (n % ROWS) * S;
    groupNames.forEach((g, col) => {
      cells[g] = { x: x0 + col * S, y };
      sheet.draw(f.cells[g], cells[g].x, y);
    });
    return { tag: f.tag, index: f.i, cells, anchors: f.anchors, ...(f.face ? { face: f.face } : {}), ...(f.hideDesk ? { hideDesk: true } : {}) };
  }),
};

// ---- progress board with no room, and the chalk font ----
/** Chalk colours must be palette colours. @param {{ chalk: { ink: string, dim: string } }} b @param {string} where */
function checkChalk(b, where) {
  for (const k of ['ink', 'dim']) if (!allowed.has(String(b.chalk?.[k]).replace('#', ''))) errors.push(`${where}: chalk ${k} ${b.chalk?.[k]} is not a palette colour`);
}
const plainBoard = Canvas.load(ART + 'board/plain.png');
checkPalette(plainBoard, 'board/plain');
if (!cfg.board) errors.push('companion.config.json: no board');
else checkChalk(cfg.board, 'board');
const chalkFont = Canvas.load(ART + 'board/chalk-font.png');
checkPalette(chalkFont, 'board/chalk-font');
json.board = { image: 'board.png', w: plainBoard.w, h: plainBoard.h, pivot: { x: 0, y: 0 }, ...cfg.board };
json.chalkFont = { image: 'chalk-font.png', ...cfg.chalkFont };

// ---- items ----
// art/items/<id>/meta.json ({ slot, keepsHair?, sleeves? }) + <part>.png and <part>.anchors.png (one marker
// pixel = the pivot). Parts: main (always); hair also back, hat_main, hat_back (worn under a hat).
const items = {};
const itemFiles = [];
const itemsDir = ART + 'items/';
for (const id of fs.existsSync(itemsDir) ? fs.readdirSync(itemsDir).sort() : []) {
  const dir = `${itemsDir}${id}/`;
  const meta = JSON.parse(fs.readFileSync(dir + 'meta.json', 'utf8'));
  /** @param {string} part */
  const readPart = (part) => {
    let img;
    /** @type {number[] | undefined} */
    let loop;
    if (fs.existsSync(`${dir}${part}.0.png`)) {
      // a looping part: <part>.<n>.png frames, packed side by side into one strip
      const fr = [];
      while (fs.existsSync(`${dir}${part}.${fr.length}.png`)) fr.push(Canvas.load(`${dir}${part}.${fr.length}.png`));
      fr.forEach((f, n) => checkPalette(f, `items/${id}/${part}.${n}`));
      if (fr.some((f) => f.w !== fr[0].w || f.h !== fr[0].h)) errors.push(`items/${id}/${part}: frames differ in size`);
      loop = meta.loop;
      if (part !== 'main' || !Array.isArray(loop) || loop.length !== fr.length) {
        errors.push(`items/${id}/${part}: ${fr.length} frames but meta.loop has ${loop?.length ?? 'none'} (only main may loop)`);
        return undefined;
      }
      img = new Canvas(fr[0].w * fr.length, fr[0].h);
      fr.forEach((f, n) => img.draw(f, n * fr[0].w, 0));
      img.frameW = fr[0].w;
    } else if (fs.existsSync(`${dir}${part}.png`)) {
      img = Canvas.load(`${dir}${part}.png`);
      checkPalette(img, `items/${id}/${part}`);
    } else return undefined;
    const a = readAnchors(Canvas.load(`${dir}${part}.anchors.png`), `items/${id}/${part}.anchors`);
    const pivot = a.head;
    if (!pivot) { errors.push(`items/${id}/${part}: no pivot marker`); return undefined; }
    const image = `items/${part === 'main' ? id : `${id}.${part}`}.png`;
    itemFiles.push([img, image]);
    return { image, w: img.frameW ?? img.w, h: img.h, pivot, ...(loop ? { frames: loop } : {}) };
  };
  const main = readPart('main');
  if (!main) { errors.push(`items/${id}: no main part`); continue; }
  const back = readPart('back'), hatMain = readPart('hat_main'), hatBack = readPart('hat_back');
  // backgrounds: the room's progress board (scene-sized part) and where its chalk goes
  const board = readPart('board');
  if (meta.slot === 'background' && (!board || !meta.board)) errors.push(`items/${id}: a background needs a board part and meta.board`);
  if (board && meta.board) checkChalk(meta.board, `items/${id}`);
  items[id] = {
    slot: meta.slot, ...main,
    ...(meta.keepsHair ? { keepsHair: true } : {}),
    ...(back ? { back } : {}),
    ...(hatMain || hatBack ? { underHat: { ...(hatMain ? { main: hatMain } : {}), ...(hatBack ? { back: hatBack } : {}) } } : {}),
    ...(meta.sleeves !== undefined ? { sleeves: meta.sleeves } : {}),
    ...(meta.moment ? { moment: meta.moment } : {}),
    ...(board && meta.board ? { board: { ...board, ...meta.board } } : {}),
  };
  if (meta.moment && !tags[meta.moment]) errors.push(`items/${id}: moment tag "${meta.moment}" is not in the sheet`);
}

if (errors.length) {
  console.error('ERRORS:\n  ' + errors.join('\n  '));
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
sheet.save(OUT + 'companion.png');
plainBoard.save(OUT + 'board.png');
chalkFont.save(OUT + 'chalk-font.png');
fs.writeFileSync(OUT + 'companion.json', JSON.stringify(json, null, 2) + '\n');
fs.rmSync(OUT + 'items', { recursive: true, force: true });
fs.mkdirSync(OUT + 'items', { recursive: true });
for (const [img, image] of itemFiles) img.save(OUT + image);
fs.writeFileSync(OUT + 'items.json', JSON.stringify(items, null, 2) + '\n');
if (warnings.length) console.warn('warnings:\n  ' + warnings.join('\n  '));
console.log(`built ${frames.length} frames (${tagNames.join(', ')}), ${Object.keys(items).length} items`);
