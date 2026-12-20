// Checks the built sprites in static/sprites (run `npm run art` first).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Canvas } from '../tools/png.mjs';
import { C as PALETTE_C, PALETTE } from '../tools/palette.mjs';
import { crownOf, headMask } from '../tools/shapes.mjs';
import { POSES } from '../tools/generate-art.mjs';
import { CHAR_X as T_CHAR_X, SCENE_H as T_SCENE_H, SCENE_W as T_SCENE_W } from '../tools/layout.mjs';
import { CHAR_X, SCENE_H, SCENE_W } from '../src/lib/companion/scene';
import { SLEEVE_MASK } from '../src/lib/companion/items';
import { DIRECTOR_TAGS } from '../src/lib/companion/animation';
import { chalkPlan } from '../tools/chalk.mjs';
import { FLOOR } from '../tools/items/boards.mjs';

const OUT = fileURLToPath(new URL('../static/sprites/', import.meta.url));
type Frame = { tag: string; index: number; hideDesk?: true; cells: Record<string, { x: number; y: number }>; anchors: Record<string, { x: number; y: number }>; face?: { x: number; y: number; w: number; h: number } };
const sheet: { version: number; groups: string[]; drawOrder: string[]; spots: Record<string, { x: number; y: number }>; tags: Record<string, { from: number; to: number }>; frames: Frame[] } = JSON.parse(fs.readFileSync(OUT + 'companion.json', 'utf8'));
type Part = { image: string; pivot: { x: number; y: number }; w: number; h: number };
type Item = Part & { slot: string; frames?: number[]; moment?: string; keepsHair?: true; back?: Part; underHat?: { main: Part; back?: Part }; sleeves?: string[] | null };
const items: Record<string, Item> = JSON.parse(fs.readFileSync(OUT + 'items.json', 'utf8'));
const partsOf = (it: Item): Part[] => [it, it.back, it.underHat?.main, it.underHat?.back].filter((p): p is Part => !!p);
const hats = Object.fromEntries(Object.entries(items).filter(([, it]) => it.slot === 'head'));
const png = Canvas.load(OUT + 'companion.png');
const allowed = new Set(PALETTE.map(([, h]) => h));
const hex = (c: number[]) => c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

/** One 64×64 cell, copied row by row (drawing the whole sheet per cell was too slow). */
function cell(f: Frame, group: string) {
  const c = new Canvas(64, 64);
  const { x, y } = f.cells[group];
  for (let r = 0; r < 64; r++) {
    const from = ((y + r) * png.w + x) * 4;
    c.data.set(png.data.subarray(from, from + 64 * 4), r * 64 * 4);
  }
  return c;
}
const frame = (tag: string, i: number) => sheet.frames.find((f) => f.tag === tag && f.index === i)!;

describe('built sprites', () => {
  it('groups and draw order', () => {
    expect(sheet.version).toBe(2);
    expect(sheet.groups).toEqual(['torso', 'head', 'desk', 'front', 'sleeves', 'fx']);
    expect(sheet.drawOrder).toEqual([
      'item:background', 'board', 'chalk', 'item:hairBack', 'torso', 'item:outfit', 'head', 'item:face', 'item:bangs', 'item:head',
      'desk', 'item:deskDecor', 'item:deskAction', 'front', 'sleeves', 'fx',
    ]);
    expect(Object.keys(sheet.spots).sort()).toEqual(['deskAction', 'deskDecor']);
  });

  it('every frame has head and body markers; body = torso top centre', () => {
    for (const f of sheet.frames) {
      expect(f.anchors.head, `${f.tag}/${f.index}`).toBeDefined();
      expect(f.anchors.body, `${f.tag}/${f.index}`).toEqual({ x: 35, y: 35 + (POSES[f.tag][f.index].torso ?? 0) });
    }
  });

  it('sleeve mask never on hand or prop pixels', () => {
    const ok = new Set([hex(PALETTE_C.skin), hex(PALETTE_C.grey1)]);
    const bad: string[] = []; // collected, not one expect per pixel (too slow over ~120 frames)
    for (const f of sheet.frames) {
      const pose = POSES[f.tag][f.index];
      const hand = pose.hand ?? [36, 50];
      const farHand = pose.far ?? [24, 49.5];
      const mask = cell(f, 'sleeves'), front = cell(f, 'front');
      for (let y = 0; y < 64; y++)
        for (let x = 0; x < 64; x++) {
          if (!mask.get(x, y)[3]) continue;
          const where = `${f.tag}/${f.index} ${x},${y}`;
          if (!ok.has(hex(front.get(x, y)))) bad.push(`${where}: under #${hex(front.get(x, y))}`);
          if (Math.hypot(x + 0.5 - hand[0], y + 0.5 - hand[1]) <= 3) bad.push(`${where}: on the hand`);
          if (Math.hypot(x + 0.5 - farHand[0], y + 0.5 - farHand[1]) <= 2.5) bad.push(`${where}: on the far hand`);
        }
    }
    expect(bad.slice(0, 5)).toEqual([]);
    const count = (tag: string, i: number) => {
      const m = cell(frame(tag, i), 'sleeves');
      let n = 0;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (m.get(x, y)[3]) n++;
      return n;
    };
    expect(count('exam', 0)).toBeGreaterThan(10);
    expect(count('passed', 0)).toBeGreaterThan(10);
  });

  it('sleeve mask uses only the three shade colours, all three somewhere', () => {
    const seen = new Set<string>();
    for (const f of sheet.frames) {
      const m = cell(f, 'sleeves');
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (m.get(x, y)[3]) seen.add(hex(m.get(x, y)));
    }
    expect([...seen].sort()).toEqual([hex(PALETTE_C.skin), hex(PALETTE_C.grey1), hex(PALETTE_C.grey2)].sort());
  });

  it('torso layer has no head; head layer has the eye whites', () => {
    const torso = cell(frame('idle', 0), 'torso'), head = cell(frame('idle', 0), 'head');
    let above = 0, whites = 0;
    for (let y = 0; y < 30; y++) for (let x = 0; x < 64; x++) if (torso.get(x, y)[3]) above++;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (head.get(x, y)[3] && hex(head.get(x, y)) === 'ffffff') whites++;
    expect(above).toBe(0);
    expect(whites).toBeGreaterThan(10);
  });

  it('sheet wraps into columns: no side over 4096, every cell inside it, no two cells overlap', () => {
    expect(png.w).toBeLessThanOrEqual(4096);
    expect(png.h).toBeLessThanOrEqual(4096);
    const seen = new Set<string>();
    for (const f of sheet.frames)
      for (const g of sheet.groups) {
        const { x, y } = f.cells[g];
        expect(x + 64 <= png.w && y + 64 <= png.h, `${f.tag}/${f.index} ${g}`).toBe(true);
        expect(seen.has(`${x},${y}`), `${f.tag}/${f.index} ${g}`).toBe(false);
        seen.add(`${x},${y}`);
      }
  });

  it('has every tag with its frame count', () => {
    const count = (t: string) => sheet.tags[t].to - sheet.tags[t].from + 1;
    expect(Object.fromEntries(Object.keys(sheet.tags).map((t) => [t, count(t)]))).toEqual({
      idle: 6, raise_hand_in: 3, raise_hand_hold: 2, raise_hand_out: 2,
      studying: 8, study_page: 4, noted: 8, exam: 25, passed_in: 1, passed: 4, failed: 9,
      doze_in: 7, doze: 4, wake: 5, boop: 6, drowsy: 8, waiting: 17, moment_mug: 9, moment_cat: 11, study_scratch: 10, study_twirl: 18, idle_goofy: 6, studying_goofy: 8,
    });
  });

  it('every tag the director plays is in the sheet, and every next names a sheet tag', () => {
    expect(DIRECTOR_TAGS.filter((t) => !sheet.tags[t])).toEqual([]);
    const tags = sheet.tags as Record<string, { next?: string | null }>;
    expect(Object.values(tags).map((t) => t.next).filter((n) => n && !tags[n])).toEqual([]);
  });

  it('loop and next as designed', () => {
    const t = sheet.tags as unknown as Record<string, { loop: boolean; next: string | null }>;
    for (const k of ['idle', 'raise_hand_hold', 'studying', 'exam', 'passed', 'waiting', 'idle_goofy', 'studying_goofy']) expect(t[k].loop, k).toBe(true);
    for (const k of ['study_page', 'study_scratch', 'study_twirl', 'noted', 'failed', 'raise_hand_out']) expect([t[k].loop, t[k].next], k).toEqual([false, null]);
    expect(t.passed_in.next).toBe('passed');
    expect(t.raise_hand_in.next).toBe('raise_hand_hold');
    expect(t.doze_in.next).toBe('doze');
    expect(t.doze.loop).toBe(true);
    expect(t.drowsy.loop).toBe(true);
    for (const k of ['wake', 'boop', 'moment_mug', 'moment_cat']) expect([t[k].loop, t[k].next], k).toEqual([false, null]);
  });

  it('goofy twins: same timings as idle/studying, confused mouth on every frame, nothing else changed', () => {
    for (const base of ['idle', 'studying']) {
      const twin = POSES[`${base}_goofy`];
      expect(twin.map((f) => f.ms)).toEqual(POSES[base].map((f) => f.ms));
      twin.forEach((f, i) => expect({ ...f, face: { ...f.face, mouth: POSES[base][i].face.mouth } }).toEqual(POSES[base][i]));
      expect(twin.every((f) => f.face.mouth === 'confused')).toBe(true);
    }
  });

  it("dozing: z's on the fx layer only", () => {
    const f = frame('doze', 0);
    const count = (g: string) => {
      const c = cell(f, g);
      let n = 0;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (c.get(x, y)[3] && hex(c.get(x, y)) === hex(PALETTE_C.navy1)) n++;
      return n;
    };
    expect(count('fx')).toBeGreaterThan(0);
    for (const g of ['torso', 'head', 'front']) expect(count(g), g).toBe(0);
  });

  it('no head item pokes more than 1 px above the frame, in any frame', () => {
    for (const f of sheet.frames)
      for (const [name, h] of Object.entries(hats))
        expect(f.anchors.head.y - h.pivot.y, `${name} ${f.tag}/${f.index}`).toBeGreaterThanOrEqual(-1); // beanie pom: 1 px accepted 2026-11-24
  });

  it('exam: sweat drop on the fx layer, pencil on the hands layer, not on the head', () => {
    const f = frame('exam', 0);
    const fx = cell(f, 'fx'), front = cell(f, 'front'), back = cell(f, 'head');
    let teal = 0, yellowFront = 0, yellowBack = 0;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        if (hex(fx.get(x, y)) === hex(PALETTE_C.teal)) teal++;
        if (front.get(x, y)[3] && hex(front.get(x, y)) === hex(PALETTE_C.yellow)) yellowFront++;
        if (back.get(x, y)[3] && hex(back.get(x, y)) === hex(PALETTE_C.yellow)) yellowBack++;
      }
    expect(teal).toBeGreaterThan(0);
    expect(yellowFront).toBeGreaterThan(0);
    expect(yellowBack).toBe(0);
  });

  it('failed: the slump has no ω, the last frame has it back', () => {
    const hasOmegaTop = (f: Frame) => {
      const [dx, dy] = POSES[f.tag][f.index].head;
      const back = cell(f, 'head');
      return [27, 30, 33].every((x) => hex(back.get(x + dx, 31 + dy)) === hex(PALETTE_C.outline));
    };
    expect(hasOmegaTop(frame('failed', 1))).toBe(false);
    expect(hasOmegaTop(frame('failed', 8))).toBe(true);
  });

  it('waiting: envelope on the hands layer (front) in every frame, never in the back', () => {
    for (let i = 0; i < 17; i++) {
      expect(hex(cell(frame('waiting', i), 'front').get(20, 44)), `${i}`).toBe(hex(PALETTE_C.red1)); // seal, on the book's left page
      expect(cell(frame('waiting', i), 'head').get(20, 44)[3], `${i}`).toBe(0);
    }
  });

  it('waiting: tap lines only when the hand is down on the desk, 6 taps', () => {
    const taps = POSES.waiting.filter((f) => f.tap);
    expect(taps).toHaveLength(6);
    for (const f of taps) expect(f.hand).toEqual([44, 49]);
  });

  it('passed holds the diploma up on the hands layer', () => {
    const front = cell(frame('passed', 0), 'front');
    let red = 0;
    for (let y = 0; y < 20; y++) for (let x = 44; x < 64; x++) if (front.get(x, y)[3] && hex(front.get(x, y)) === hex(PALETTE_C.red1)) red++;
    expect(red).toBeGreaterThan(0);
  });

  it("every frame's head marker is the crown of that frame's head", () => {
    for (const f of sheet.frames) {
      const [dx, dy] = POSES[f.tag][f.index].head;
      expect(f.anchors.head, `${f.tag}/${f.index}`).toEqual(crownOf(dx, dy));
    }
  });

  it("every frame's face box is the bounding box of that frame's head", () => {
    for (const f of sheet.frames) {
      const [dx, dy] = POSES[f.tag][f.index].head;
      const m = headMask(dx, dy);
      let x0 = 64, y0 = 64, x1 = -1, y1 = -1;
      m.forEach((x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
      expect(f.face, `${f.tag}/${f.index}`).toEqual({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
  });

  it('only palette colours', () => {
    const images = [png, ...Object.values(items).flatMap(partsOf).map((p) => Canvas.load(OUT + p.image))];
    // Straight over the pixel buffer: the sheet is ~100 frames, per-pixel expects were too slow.
    const packed = new Set([...allowed].map((h) => parseInt(h, 16)));
    const bad: string[] = [];
    for (const img of images)
      for (let i = 0; i < img.data.length; i += 4) {
        const a = img.data[i + 3];
        if (a === 0) continue;
        const rgb = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
        if (a !== 255 || !packed.has(rgb)) bad.push(`#${rgb.toString(16).padStart(6, '0')}/${a} at ${(i / 4) % img.w},${Math.floor(i / 4 / img.w)}`);
      }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('faces left', () => {
    const back = cell(frame('idle', 0), 'head');
    const xs: number[] = [];
    for (let y = 20; y < 32; y++) for (let x = 19; x < 48; x++) if (hex(back.get(x, y)) === 'ffffff') xs.push(x);
    expect(xs.length).toBeGreaterThan(10); // the eye whites
    expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeLessThan(33);
  });

  it('raised hand is drawn on the hands layer', () => {
    const f = frame('raise_hand_hold', 0);
    const front = cell(f, 'front'), back = cell(f, 'head');
    let inFront = 0, inBack = 0;
    for (let y = 0; y < 20; y++)
      for (let x = 50; x < 64; x++) {
        if (front.get(x, y)[3]) inFront++;
        if (back.get(x, y)[3]) inBack++;
      }
    expect(inFront).toBeGreaterThan(0);
    expect(inBack).toBe(0);
  });

  it('hats sit on the head; hair under them is hidden along row 15 (x 22–45)', () => {
    const crown = crownOf(0, 0);
    for (const [name, h] of Object.entries(hats).filter(([, h]) => !h.keepsHair)) {
      const img = Canvas.load(OUT + h.image);
      for (let x = 22; x <= 45; x++) expect(img.get(x - crown.x + h.pivot.x, 15 - crown.y + h.pivot.y)[3], `${name} ${x},15`).toBeGreaterThan(0);
      expect(h.pivot.x, name).toBeLessThan(h.w);
      expect(h.pivot.y, name).toBeLessThan(h.h);
      const bottom = crown.y + (h.h - 1 - h.pivot.y);
      expect(bottom, name).toBeLessThan(23); // above the eyes
      expect(bottom, name).toBeGreaterThanOrEqual(crown.y + 2); // reaches down onto the head, not floating
    }
  });

  it('items.json lists the expected ids and slots', () => {
    expect(Object.fromEntries(Object.entries(items).map(([id, it]) => [id, it.slot]))).toEqual({
      beanie: 'head', grad_cap: 'head', hair_crop: 'hair', hair_bob: 'hair', hair_fluffy: 'hair', hair_ponytail: 'hair',
      ball_cap: 'head', headphones: 'head',
      round_glasses: 'face', ms_perfect: 'face', square_glasses: 'face', blush_stickers: 'face',
      tshirt: 'outfit', sweater: 'outfit', ms_passed_5: 'outfit',
      pencil_cup: 'deskDecor', desk_lamp: 'deskDecor', ms_days_7: 'deskDecor', book_stack: 'deskDecor', mug: 'deskAction', ms_passed_10: 'deskAction', room_worn: 'background', room_cozy: 'background', ms_passed_25: 'background',
    });
    expect(items.hair_ponytail.back).toBeDefined();
    for (const id of ['hair_crop', 'hair_bob', 'hair_fluffy', 'hair_ponytail']) expect(items[id].underHat?.main, id).toBeDefined();
    expect(items.tshirt.sleeves).toEqual(['#6cbf74', '#6cbf74', '#4aa8a6']);
  });

  it('outfits: 3 sleeve colours, cover the torso below the neck, and the tee leaves the neck open', () => {
    const torsoAt = (it: Item, x: number, y: number) => {
      const f = frame('idle', 0), img = Canvas.load(OUT + it.image);
      return img.get(x - f.anchors.body.x + it.pivot.x, y - f.anchors.body.y + it.pivot.y);
    };
    for (const id of ['tshirt', 'sweater', 'ms_passed_5']) {
      expect(items[id].sleeves, id).toHaveLength(3);
      for (const [x, y] of [[31, 42], [35, 45], [39, 44]]) expect(torsoAt(items[id], x, y)[3], `${id} ${x},${y}`).toBeGreaterThan(0);
    }
    expect(torsoAt(items.tshirt, 34, 37)[3]).toBe(0);
    expect(torsoAt(items.sweater, 34, 37)[3]).toBeGreaterThan(0);
  });

  it('head, hair and face parts are not cut off: every opaque pixel on their border is outline', () => {
    const OUTLINE = '3a3230';
    // Line art with no outline by design: coloured glasses frames, the grad cap's tassel.
    const LINE_ART = new Set(['grad_cap main', 'round_glasses main', 'square_glasses main']);
    const bad = new Set<string>();
    for (const [id, it] of Object.entries(items).filter(([, it]) => ['head', 'hair', 'face'].includes(it.slot))) {
      const parts: [string, Part, boolean][] = [['main', it, false], ['back', it.back!, false], ['hat_main', it.underHat?.main!, true], ['hat_back', it.underHat?.back!, true]];
      for (const [name, p, underHat] of parts) {
        if (!p) continue;
        const img = Canvas.load(OUT + p.image);
        for (let y = 0; y < p.h; y++)
          for (let x = 0; x < p.w; x++) {
            const border = x === 0 || x === p.w - 1 || y === p.h - 1 || (y === 0 && !underHat); // under-hat tops hide under the hat
            const px = img.get(x, y);
            if (border && px[3] && hex(px) !== OUTLINE && !LINE_ART.has(`${id} ${name}`)) bad.add(`${id} ${name}`);
          }
      }
    }
    expect([...bad]).toEqual([]);
  });

  it("every part's pivot is inside it", () => {
    for (const [id, it] of Object.entries(items))
      for (const p of partsOf(it)) {
        if (it.slot === 'background') continue;
        expect(p.pivot.x, `${id} ${p.image}`).toBeLessThan(p.w);
        expect(p.pivot.y, `${id} ${p.image}`).toBeLessThan(p.h);
        const img = Canvas.load(OUT + p.image);
        const n = p === it && it.frames ? it.frames.length : 1; // a looping main part is a strip of n frames
        expect([img.w, img.h], p.image).toEqual([p.w * n, p.h]);
      }
  });

  describe('progress boards', () => {
    type Board = Part & { area: { x: number; y: number; w: number; h: number }; chalk: { ink: string; dim: string } };
    const fullSheet = JSON.parse(fs.readFileSync(OUT + 'companion.json', 'utf8')) as { board: Board; chalkFont: { image: string; h: number; glyphs: Record<string, { x: number; w: number }> } };
    const boards: [string, Board][] = [
      ['default', fullSheet.board],
      ...Object.entries(items).filter(([, it]) => it.slot === 'background').map(([id, it]) => [id, (it as Item & { board: Board }).board] as [string, Board]),
    ];

    it('every background and the default have a board: scene-sized, area on the green face, chalk in the palette', () => {
      expect(boards.length).toBeGreaterThanOrEqual(4);
      for (const [id, b] of boards) {
        expect(b, id).toBeDefined();
        expect([b.w, b.h, b.pivot.x, b.pivot.y], id).toEqual([SCENE_W, SCENE_H, 0, 0]);
        const img = Canvas.load(OUT + b.image);
        for (let y = b.area.y; y < b.area.y + b.area.h; y++)
          for (let x = b.area.x; x < b.area.x + b.area.w; x++) if (hex(img.get(x, y)) !== hex(PALETTE_C.board)) expect.fail(`${id} ${x},${y}: area not on the board face`);
        for (const c of [b.chalk.ink, b.chalk.dim]) expect(allowed.has(c.replace('#', '')), `${id} ${c}`).toBe(true);
      }
    });

    it('boards stand on the floor left of Moyu: opaque pixels only at x < 128, feet at or below the floor line', () => {
      for (const [id, b] of boards) {
        const img = Canvas.load(OUT + b.image);
        let lowest = -1;
        for (let y = 0; y < img.h; y++)
          for (let x = 0; x < img.w; x++)
            if (img.get(x, y)[3]) {
              if (x >= CHAR_X) expect.fail(`${id} ${x},${y}: right of x 128`);
              lowest = y;
            }
        expect(lowest, id).toBeGreaterThanOrEqual(FLOOR);
      }
    });

    it('chalk font: every glyph, white only', () => {
      expect(Object.keys(fullSheet.chalkFont.glyphs).sort()).toEqual(['%', '/', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'hourglass', 'mo', 'yu'].sort());
      const img = Canvas.load(OUT + fullSheet.chalkFont.image);
      expect(img.h).toBe(11);
      for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.get(x, y)[3]) expect(hex(img.get(x, y))).toBe('ffffff');
    });

    it('摸鱼 (no topic) fits every board area', () => {
      for (const [id, b] of boards) {
        const p = chalkPlan(null, b.area, fullSheet.chalkFont);
        const [mo, yu] = p.glyphs;
        expect(mo.x, id).toBeGreaterThanOrEqual(b.area.x);
        expect(yu.x + fullSheet.chalkFont.glyphs.yu.w, id).toBeLessThanOrEqual(b.area.x + b.area.w);
        expect(mo.y, id).toBeGreaterThanOrEqual(b.area.y);
        expect(mo.y + 11, id).toBeLessThanOrEqual(b.area.y + b.area.h);
      }
    });

    it('40/40 and hourglass 100% fit every board area', () => {
      for (const [id, b] of boards)
        for (const c of [{ kind: 'cycle', answered: 40, total: 40 }, { kind: 'exam', pct: 100 }] as const) {
          const p = chalkPlan(c, b.area, fullSheet.chalkFont);
          const last = p.glyphs.at(-1)!;
          expect(p.glyphs[0].x, `${id} ${c.kind}`).toBeGreaterThanOrEqual(b.area.x);
          expect(last.x + fullSheet.chalkFont.glyphs[last.key].w, `${id} ${c.kind}`).toBeLessThanOrEqual(b.area.x + b.area.w);
          expect(p.bar!.y + 4, `${id} ${c.kind}`).toBeLessThanOrEqual(b.area.y + b.area.h);
        }
    });
  });

  it('tools/layout.mjs scene numbers match src/lib/companion/scene.ts', () => {
    expect([T_SCENE_W, T_SCENE_H, T_CHAR_X]).toEqual([SCENE_W, SCENE_H, CHAR_X]);
  });

  it('backgrounds are scene-sized; their left 45 % stays quiet (within 0.13 luminance of the wall or floor)', () => {
    const lum = (p: number[]) => (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255;
    const bgs = Object.entries(items).filter(([, it]) => it.slot === 'background');
    expect(bgs.length).toBeGreaterThanOrEqual(3);
    for (const [id, bg] of bgs) {
      expect([bg.w, bg.h, bg.pivot.x, bg.pivot.y], id).toEqual([SCENE_W, SCENE_H, 0, 0]);
      const img = Canvas.load(OUT + bg.image);
      const wall = lum(img.get(0, 0)), floor = lum(img.get(0, SCENE_H - 1));
      for (let y = 0; y < SCENE_H; y++)
        for (let x = 0; x < Math.floor(SCENE_W * 0.45); x++) {
          const p = img.get(x, y);
          expect(p[3], `${id} ${x},${y} opaque`).toBe(255);
          const d = Math.min(Math.abs(lum(p) - wall), Math.abs(lum(p) - floor));
          if (d > 0.13) expect.fail(`${id} ${x},${y}: luminance ${d.toFixed(3)} from wall/floor`);
        }
    }
  });

  it('mug: a 3–4 frame steam loop of 1.2–1.8 s, and its moment', () => {
    const f = items.mug.frames!;
    expect(f.length).toBeGreaterThanOrEqual(3);
    expect(f.length).toBeLessThanOrEqual(4);
    const total = f.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(1200);
    expect(total).toBeLessThanOrEqual(1800);
    expect(items.mug.moment).toBe('moment_mug');
    const strip = Canvas.load(OUT + items.mug.image);
    expect([strip.w, strip.h]).toEqual([items.mug.w * f.length, items.mug.h]);
  });

  it('desk cat: a 4 frame tail loop of 2–2.8 s, its moment, at most 10×10', () => {
    const f = items.ms_passed_10.frames!;
    expect(f).toHaveLength(4);
    const total = f.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(2000);
    expect(total).toBeLessThanOrEqual(2800);
    expect(items.ms_passed_10.moment).toBe('moment_cat');
    expect(items.ms_passed_10.w).toBeLessThanOrEqual(10);
    expect(items.ms_passed_10.h).toBeLessThanOrEqual(10);
  });

  const QUESTION = ['.ooo.', 'o...o', '...o.', '..o..', '.....', '..o..'];
  /** Where the `?` glyph sits on a frame's fx layer (teal, exact shape), or null. */
  const questionAt = (f: Frame) => {
    const c = cell(f, 'fx');
    const teal = hex(PALETTE_C.teal);
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && !!c.get(x, y)[3] && hex(c.get(x, y)) === teal;
    for (let y = 0; y <= 64 - 6; y++)
      for (let x = 0; x <= 64 - 5; x++)
        if (QUESTION.every((row, j) => [...row].every((ch, i) => on(x + i, y + j) === (ch === 'o')))) return [x, y];
    return null;
  };
  const durationOf = (tag: string) => (sheet.tags[tag] as unknown as { durations: number[] }).durations.reduce((a, b) => a + b, 0);

  it('study_scratch: 2.0–2.8 s; the ? shows on every rub frame (not the rise and lower frames) and on no other tag', () => {
    const total = durationOf('study_scratch');
    expect(total).toBeGreaterThanOrEqual(2000);
    expect(total).toBeLessThanOrEqual(2800);
    const t = sheet.tags.study_scratch;
    const fr = sheet.frames.slice(t.from, t.to + 1);
    expect(fr.slice(1, -1).every((f) => questionAt(f))).toBe(true);
    expect(sheet.frames.filter((f) => f.tag !== 'study_scratch' && questionAt(f)).map((f) => f.tag)).toEqual([]);
  });

  it('study_twirl: 1.6–2.4 s; the eraser takes 8 different places while it spins', () => {
    const total = durationOf('study_twirl');
    expect(total).toBeGreaterThanOrEqual(1600);
    expect(total).toBeLessThanOrEqual(2400);
    const t = sheet.tags.study_twirl;
    const pink = hex(PALETTE_C.pink);
    const places = new Set<string>();
    for (const f of sheet.frames.slice(t.from, t.to + 1)) {
      const c = cell(f, 'front');
      const px: number[][] = [];
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (c.get(x, y)[3] && hex(c.get(x, y)) === pink) px.push([x, y]);
      if (px.length) places.add(px.map((p) => p.join(',')).join(' '));
    }
    expect(places.size).toBeGreaterThanOrEqual(8);
  });

  it('moment_cat: 2.5–3.5 s; the cat is drawn by the frames in the middle; purr marks (pink) on fx only there', () => {
    const t = sheet.tags.moment_cat as unknown as { from: number; to: number; durations: number[] };
    const total = t.durations.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(2500);
    expect(total).toBeLessThanOrEqual(3500);
    const fr = sheet.frames.slice(t.from, t.to + 1);
    expect(fr[0].hideDesk ?? false).toBe(false);
    expect(fr.at(-1)!.hideDesk ?? false).toBe(false);
    expect(fr.some((f) => f.hideDesk)).toBe(true);
    const pink = hex(PALETTE_C.pink);
    const hasPink = (f: Frame) => {
      const c = cell(f, 'fx');
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (c.get(x, y)[3] && hex(c.get(x, y)) === pink) return true;
      return false;
    };
    expect(fr.some(hasPink)).toBe(true);
    expect(sheet.frames.filter((f) => f.tag !== 'moment_cat' && hasPink(f)).map((f) => f.tag)).toEqual([]);
  });

  it('every item moment is a one-shot sheet tag', () => {
    for (const [id, it] of Object.entries(items)) if (it.moment) expect(sheet.tags[it.moment], id).toBeDefined();
  });

  it('moment_mug: 2–3 s; the mug leaves the desk only in the middle frames', () => {
    const t = sheet.tags.moment_mug as unknown as { from: number; to: number; durations: number[] };
    const total = t.durations.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(2000);
    expect(total).toBeLessThanOrEqual(3000);
    const hidden = sheet.frames.slice(t.from, t.to + 1).map((f) => !!f.hideDesk);
    expect(hidden[0]).toBe(false);
    expect(hidden[hidden.length - 1]).toBe(false);
    expect(hidden.some(Boolean)).toBe(true);
    // only desk item moments hide the desk item
    expect(sheet.frames.filter((f) => f.hideDesk && !f.tag.startsWith('moment_')).map((f) => f.tag)).toEqual([]);
  });

  it('desk items stand on the desk in their spot', () => {
    const range = { deskDecor: [2, 15], deskAction: [46, 55] } as const;
    for (const slot of ['deskDecor', 'deskAction'] as const)
      for (const [id, it] of Object.entries(items).filter(([, it]) => it.slot === slot)) {
        expect(it.pivot.y, id).toBe(it.h - 1);
        const left = sheet.spots[slot].x - it.pivot.x;
        expect(left, id).toBeGreaterThanOrEqual(range[slot][0]);
        expect(left + it.w - 1, id).toBeLessThanOrEqual(range[slot][1]);
        expect(sheet.spots[slot].y - it.pivot.y, `${id} top`).toBeGreaterThanOrEqual(14); // clear of the bubble
      }
  });

  it('face items and headphones leave at least 80 % of the eye whites (idle, exam)', () => {
    for (const [id, it] of Object.entries(items).filter(([, it]) => it.slot === 'face' || it.keepsHair))
      for (const f of [frame('idle', 0), frame('exam', 5)]) expect(eyeWhitesLeft(f, [it]), `${id} ${f.tag}`).toBeGreaterThanOrEqual(0.8);
  });

  it('headphones keep the hair and stay within 3 px of the head sides', () => {
    expect(items.headphones.keepsHair).toBe(true);
    const crown = crownOf(0, 0), h = items.headphones;
    expect(crown.x - h.pivot.x).toBeGreaterThanOrEqual(20 - 3);
    expect(crown.x - h.pivot.x + h.w - 1).toBeLessThanOrEqual(47 + 3);
  });

  /** Share of the head's eye whites still visible with these parts drawn on the head anchor. */
  const eyeWhitesLeft = (f: Frame, parts: Part[]) => {
    const head = cell(f, 'head');
    const withItems = cell(f, 'head');
    for (const p of parts) withItems.draw(Canvas.load(OUT + p.image), f.anchors.head.x - p.pivot.x, f.anchors.head.y - p.pivot.y);
    let before = 0, after = 0;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        if (hex(head.get(x, y)) === 'ffffff' && head.get(x, y)[3]) before++;
        if (hex(withItems.get(x, y)) === 'ffffff' && withItems.get(x, y)[3]) after++;
      }
    return after / before;
  };

  it('every hair leaves at least 80 % of the eye whites, bare and under a hat (idle, exam)', () => {
    for (const [id, it] of Object.entries(items).filter(([, it]) => it.slot === 'hair'))
      for (const f of [frame('idle', 0), frame('exam', 5)])
        for (const p of [it, it.underHat?.main ?? it]) expect(eyeWhitesLeft(f, [p]), `${id} ${p.image} ${f.tag}`).toBeGreaterThanOrEqual(0.8);
  });

  it('under-hat hair starts at the hat line (y 15) and hugs the head there, 1 px wider per row', () => {
    const crown = crownOf(0, 0);
    const head = headMask(0, 0);
    const span = (y: number) => { const xs = [...Array(64).keys()].filter((x) => head.has(x, y)); return [xs[0], xs.at(-1)!]; };
    const [a, b] = span(15);
    for (const [id, it] of Object.entries(items).filter(([, it]) => it.slot === 'hair'))
      for (const p of [it.underHat?.main, it.underHat?.back].filter((p): p is Part => !!p)) {
        const img = Canvas.load(OUT + p.image);
        const x0 = crown.x - p.pivot.x, y0 = crown.y - p.pivot.y;
        for (let y = 0; y < img.h; y++)
          for (let x = 0; x < img.w; x++) {
            if (!img.get(x, y)[3]) continue;
            const fy = y0 + y, fx = x0 + x, g = fy - 15;
            expect(fy, `${id} ${p.image} ${fx},${fy}`).toBeGreaterThanOrEqual(15);
            expect(fx >= a - g && fx <= b + g, `${id} ${p.image} ${fx},${fy}`).toBe(true);
          }
      }
  });

  it("the renderer's sleeve mask colours are the mask's palette shades", () => {
    expect(SLEEVE_MASK).toEqual([PALETTE_C.skin, PALETTE_C.grey1, PALETTE_C.grey2].map((c) => '#' + hex(c)));
  });

  it('waiting: the envelope stays clear of the desk decor spot (frame x 2–15)', () => {
    for (let i = 0; i < 17; i++) {
      const front = cell(frame('waiting', i), 'front');
      for (let y = 30; y < 52; y++) for (let x = 0; x <= 15; x++) expect(hex(front.get(x, y)) === hex(PALETTE_C.red1) || hex(front.get(x, y)) === hex(PALETTE_C.paper1), `${i} ${x},${y}`).toBe(false);
    }
  });
});
