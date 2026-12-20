// Companion renderer: one sprite per entry of the sheet's draw order. Sheet groups (torso, head,
// desk, front, sleeves, fx) change texture every frame; `item:<layer>` sprites hold worn items,
// placed so their pivot lands on the slot's anchor (head, body, a desk spot or the scene corner).
// No per-frame item drawing. Sleeves: the sheet's mask column, recoloured once per outfit change.
// All positions are whole sprite pixels; the container scale is an integer.
// The app's CSP has no 'unsafe-eval': this swaps Pixi's generated shader code (new Function) for
// its CSP-safe version. Must load before any renderer is made.
import 'pixi.js/unsafe-eval';
import { Assets, Container, Graphics, loadTextures, Rectangle, Sprite, Texture, TextureStyle } from 'pixi.js';
import { advance, packCell, packSize, type SheetTag } from './frames';
import type { ItemHit, Rect } from './hit';
import { anchorFor, hairUnderHat, hexRgb, loopFrame, placeItem, recolour, SLEEVE_MASK, type BoardInfo, type ItemInfo, type Part, type Point, type Slot, type Spots } from './items';
import { BAR_H, chalkPlan, type BoardContent, type ChalkFont } from './chalk';

export type { SheetTag } from './frames';
export type { Point } from './items';

TextureStyle.defaultOptions.scaleMode = 'nearest';
// No image-decoding worker: its support check fetches a data: URL, which the CSP refuses.
loadTextures.config!.preferWorkers = false;

export type SheetFrame = {
  tag: string;
  index: number;
  cells: Record<string, Point>;
  anchors: Record<string, Point>;
  /** A desk action moment draws the item itself (in hand): the desk sprite hides on this frame. */
  hideDesk?: boolean;
  /** Bounding box of the head (the clickable face), from the hidden hit layer. */
  face?: { x: number; y: number; w: number; h: number };
};
export type Sheet = {
  format: string;
  version: number;
  image: string;
  frameSize: number;
  groups: string[];
  /** Back to front: group names and `item:<layer>` spots. */
  drawOrder: string[];
  spots: Spots;
  tags: Record<string, SheetTag>;
  frames: SheetFrame[];
  /** The progress board with no room worn. */
  board: BoardInfo;
  chalkFont: ChalkFont;
};
/** Recoloured sleeve cells, one per frame index; destroy() frees them. */
export type SleeveSet = { cells: Texture[]; destroy(): void };

export async function loadSprites(base = '/sprites/') {
  // Dev only: pick up a fresh `npm run art` on reload. Release builds use the bundled files as is.
  const bust = import.meta.env.DEV ? `?t=${Date.now()}` : '';
  const sheet: Sheet = await (await fetch(base + 'companion.json' + bust)).json();
  const items: Record<string, ItemInfo> = await (await fetch(base + 'items.json' + bust)).json();
  if (sheet.format !== 'moyus-desk/sprite' || sheet.version !== 2) throw new Error('unknown sprite format');
  const sheetTex: Texture = await Assets.load(base + sheet.image + bust);
  const S = sheet.frameSize;
  const cells = sheet.frames.map((f) =>
    Object.fromEntries(
      sheet.groups.map((g) => [g, new Texture({ source: sheetTex.source, frame: new Rectangle(f.cells[g].x, f.cells[g].y, S, S) })]),
    ),
  );
  const itemTex: Record<string, Record<string, Texture>> = {};
  for (const [id, it] of Object.entries(items)) {
    const parts: [string, Part | undefined][] = [['main', it], ['back', it.back], ['hat_main', it.underHat?.main], ['hat_back', it.underHat?.back]];
    itemTex[id] = {};
    for (const [name, p] of parts) if (p) itemTex[id][name] = await Assets.load(base + p.image + bust);
  }
  // Looping items: the main strip cut into one texture per frame.
  const itemFrames: Record<string, Texture[]> = {};
  for (const [id, it] of Object.entries(items)) {
    if (!it.frames?.length) continue;
    const src = itemTex[id].main.source;
    itemFrames[id] = it.frames.map((_, n) => new Texture({ source: src, frame: new Rectangle(n * it.w, 0, it.w, it.h) }));
  }
  // Alpha of every head, hair and face part, read once, for the face hit test.
  const itemAlpha: Record<string, Uint8Array> = {};
  for (const [id, it] of Object.entries(items)) {
    if (!FACE_SLOTS.includes(it.slot)) continue;
    const parts: [string, Part | undefined][] = [['main', it], ['hat_main', it.underHat?.main]];
    for (const [name, p] of parts) if (p) itemAlpha[p.image] = alphaOf(itemTex[id][name], p);
  }
  /** Copies every frame's sleeve cell into one packed canvas, recolours it once, and cuts it into per-frame textures. */
  const sleeveCells = (colours: [string, string, string]): SleeveSet => {
    const img = sheetTex.source.resource as CanvasImageSource;
    const size = packSize(sheet.frames.length, S);
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d')!;
    sheet.frames.forEach((f, i) => {
      const to = packCell(i, S);
      ctx.drawImage(img, f.cells.sleeves.x, f.cells.sleeves.y, S, S, to.x, to.y, S, S);
    });
    const data = ctx.getImageData(0, 0, size.w, size.h);
    data.data.set(recolour(data.data, SLEEVE_MASK.map(hexRgb), colours.map(hexRgb)));
    ctx.putImageData(data, 0, 0);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'nearest';
    const frames = sheet.frames.map((_, i) => {
      const at = packCell(i, S);
      return new Texture({ source: tex.source, frame: new Rectangle(at.x, at.y, S, S) });
    });
    return { cells: frames, destroy: () => tex.destroy(true) };
  };
  // Progress boards: '' = the default, else the background item's id.
  const boardTex: Record<string, Texture> = { '': await Assets.load(base + sheet.board.image + bust) };
  for (const [id, it] of Object.entries(items)) if (it.board) boardTex[id] = await Assets.load(base + it.board.image + bust);
  const fontTex: Texture = await Assets.load(base + sheet.chalkFont.image + bust);
  const glyphTex = Object.fromEntries(
    Object.entries(sheet.chalkFont.glyphs).map(([k, g]) => [k, new Texture({ source: fontTex.source, frame: new Rectangle(g.x, 0, g.w, g.h ?? sheet.chalkFont.h) })]),
  );
  return { sheet, cells, items, itemTex, itemFrames, itemAlpha, sleeveCells, boardTex, glyphTex };
}

/** One alpha byte per pixel of a loaded part image. */
function alphaOf(tex: Texture, p: Part): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = p.w;
  canvas.height = p.h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(tex.source.resource as CanvasImageSource, 0, 0);
  const rgba = ctx.getImageData(0, 0, p.w, p.h).data;
  const a = new Uint8Array(p.w * p.h);
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3];
  return a;
}

export type Sprites = {
  sheet: Sheet;
  cells: Record<string, Texture>[];
  items: Record<string, ItemInfo>;
  /** Per item id: main, back, hat_main, hat_back (those it has). */
  itemTex: Record<string, Record<string, Texture>>;
  /** Per looping item id: one texture per frame of its main strip. */
  itemFrames: Record<string, Texture[]>;
  /** Per part image: alpha bytes (head, hair main and face parts only). */
  itemAlpha: Record<string, Uint8Array>;
  sleeveCells(colours: [string, string, string]): SleeveSet;
  /** Progress board images: '' = the default, else per background item id. */
  boardTex: Record<string, Texture>;
  /** One white texture per chalk glyph key (tinted per board). */
  glyphTex: Record<string, Texture>;
};

/** '#rrggbb' → 0xrrggbb (Pixi tint). */
const hexRgbNum = (h: string) => parseInt(h.replace('#', ''), 16);

/** Which draw-order layer shows which part of a slot's item. */
const LAYERS: Record<Slot, { main: string; back?: string }> = {
  head: { main: 'item:head' },
  hair: { main: 'item:bangs', back: 'item:hairBack' },
  face: { main: 'item:face' },
  outfit: { main: 'item:outfit' },
  deskDecor: { main: 'item:deskDecor' },
  deskAction: { main: 'item:deskAction' },
  background: { main: 'item:background' },
};
/** A part of a worn item as drawn now, with its texture. */
type Shown = { part: Part; tex: Texture };
/** Worn items that count as the face for a click. */
const FACE_SLOTS: Slot[] = ['head', 'hair', 'face'];

export class Companion {
  readonly view = new Container();
  private layers: Record<string, Sprite> = {};
  /** The chalk on the progress board (glyph sprites and the bar), redrawn only when it changes. */
  private chalk = new Container();
  private boardContent: BoardContent = null;
  /** What the chalk shows now (board image + plan), to skip identical redraws. */
  private chalkKey = '';
  private wornIds: Partial<Record<Slot, string>> = {};
  private sleeves: SleeveSet | null = null;
  /** The loop frame each slot's looping item shows now. */
  private loopAt: Partial<Record<Slot, number>> = {};
  tag = 'idle';
  frame = 0; // index inside the tag
  private elapsed = 0;
  /** On the last frame of a finished one-shot tag; update() does nothing until the next play(). */
  private held = false;
  onFrame: (c: Companion) => void = () => {};
  /** A tag with no loop and no next has finished (called once; it holds its last frame). */
  onEnd: (tag: string) => void = () => {};

  constructor(private s: Sprites) {
    for (const name of s.sheet.drawOrder) {
      if (name === 'chalk') {
        this.chalk.label = name;
        this.view.addChild(this.chalk);
        continue;
      }
      const sp = this.view.addChild(new Sprite());
      sp.label = name;
      sp.visible = !name.startsWith('item:') && name !== 'sleeves'; // the board always shows
      this.layers[name] = sp;
    }
    this.apply();
    this.drawBoard();
  }

  get current(): SheetFrame {
    return this.s.sheet.frames[this.s.sheet.tags[this.tag].from + this.frame];
  }

  /** Starts a tag; with `keepFrame` and a tag of the same length (a goofy twin), stays on the same frame and time. */
  play(tag: string, keepFrame = false) {
    const t = this.s.sheet.tags[tag];
    if (!t) throw new Error(`no tag ${tag}`);
    const cur = this.s.sheet.tags[this.tag];
    const keep = keepFrame && !!cur && cur.to - cur.from === t.to - t.from;
    this.tag = tag;
    if (!keep) {
      this.frame = 0;
      this.elapsed = 0;
    }
    this.held = false;
    this.apply();
  }

  /** Puts an item on (replacing the slot's current one) or, with null, takes the slot's item off. */
  wear(slot: Slot, id: string | null) {
    if (id && this.s.items[id]?.slot !== slot) throw new Error(`no ${slot} item ${id}`);
    if (id) this.wornIds[slot] = id;
    else delete this.wornIds[slot];
    delete this.loopAt[slot]; // a new item starts on frame 0 until the next update
    if (slot === 'background') this.drawBoard();
    if (slot === 'outfit') {
      this.sleeves?.destroy();
      this.sleeves = null;
      const colours = id ? this.s.items[id].sleeves : null;
      if (colours) this.sleeves = this.s.sleeveCells(colours);
    }
    this.apply();
  }

  /** What the progress board says (the cycle count, a running exam, or nothing). */
  setBoard(content: BoardContent) {
    this.boardContent = content;
    this.drawBoard();
  }

  /** The worn background's board, else the default; rewrites the chalk only when it changes. */
  private drawBoard() {
    const id = this.wornIds.background;
    const board = (id && this.s.items[id]?.board) || this.s.sheet.board;
    const sp = this.layers.board;
    if (sp) {
      sp.texture = this.s.boardTex[id && this.s.items[id]?.board ? id : ''];
      const at = anchorFor('background', this.current, this.s.sheet.spots);
      sp.position.set(at.x, at.y);
    }
    const plan = chalkPlan(this.boardContent, board.area, this.s.sheet.chalkFont);
    const key = board.image + JSON.stringify(plan);
    if (key === this.chalkKey) return;
    this.chalkKey = key;
    for (const k of this.chalk.removeChildren()) k.destroy();
    const o = anchorFor('background', this.current, this.s.sheet.spots); // scene px → frame coords
    const ink = hexRgbNum(board.chalk.ink), dim = hexRgbNum(board.chalk.dim);
    for (const g of plan.glyphs) {
      const gs = new Sprite(this.s.glyphTex[g.key]);
      gs.position.set(g.x + o.x, g.y + o.y);
      gs.tint = ink;
      this.chalk.addChild(gs);
    }
    const b = plan.bar;
    if (!b) return;
    const x = b.x + o.x, y = b.y + o.y;
    const bar = new Graphics()
      .rect(x, y, b.w, 1).rect(x, y + BAR_H - 1, b.w, 1).rect(x, y, 1, BAR_H).rect(x + b.w - 1, y, 1, BAR_H).fill(dim);
    if (b.fill > 0) bar.rect(x + 1, y + 1, b.fill, BAR_H - 2).fill(ink);
    this.chalk.addChild(bar);
  }

  worn(): Partial<Record<Slot, string>> {
    return { ...this.wornIds };
  }

  /** Where the worn head item, bangs and face item are drawn now, with their alpha, for the face hit test (not the hair back part). */
  itemHits(): ItemHit[] {
    const hits: ItemHit[] = [];
    for (const slot of FACE_SLOTS) {
      const s = this.partsOf(slot)[0];
      if (s) hits.push({ ...placeItem(s.part, slot, this.current, this.s.sheet.spots), w: s.part.w, h: s.part.h, alpha: this.s.itemAlpha[s.part.image] });
    }
    return hits;
  }

  /** Where the worn desk action item stands (frame coords), even while its moment hides it; null with none. */
  deskItemRect(): Rect | null {
    const id = this.wornIds.deskAction;
    if (!id) return null;
    const it = this.s.items[id];
    const at = placeItem(it, 'deskAction', this.current, this.s.sheet.spots);
    return { x: at.x, y: at.y, w: it.w, h: it.h };
  }

  /** Advances the tag by deltaMS; looping items follow the wall clock (nowMs), even while a one-shot holds. */
  update(deltaMS: number, nowMs = Date.now()) {
    this.tickLoops(nowMs);
    if (this.held) return;
    const t = this.s.sheet.tags[this.tag];
    const r = advance(t, this.frame, this.elapsed, deltaMS);
    if (r.end === 'next' && t.next) return this.play(t.next);
    const changed = r.frame !== this.frame;
    this.frame = r.frame;
    this.elapsed = r.elapsed;
    if (changed) this.apply();
    if (r.end === 'hold') {
      this.held = true;
      this.onEnd(this.tag);
    }
  }

  /** Shows each worn looping item's frame for this time (only when it changes). */
  private tickLoops(nowMs: number) {
    for (const slot of Object.keys(LAYERS) as Slot[]) {
      const id = this.wornIds[slot];
      const fr = id ? this.s.itemFrames[id] : undefined;
      if (!fr || !this.s.items[id!].frames) continue;
      const n = loopFrame(this.s.items[id!].frames!, nowMs);
      if (n === this.loopAt[slot]) continue;
      this.loopAt[slot] = n;
      const sp = this.layers[LAYERS[slot].main];
      if (sp) sp.texture = fr[n];
    }
  }

  /**
   * The main and back parts shown for a slot right now, each with its texture. The one place that
   * decides "under a hat": hair under a head item uses its hat versions where it has them.
   */
  private partsOf(slot: Slot): [Shown | undefined, Shown | undefined] {
    const id = this.wornIds[slot];
    if (!id) return [undefined, undefined];
    const it = this.s.items[id];
    const t = this.s.itemTex[id];
    const hat = slot === 'hair' && hairUnderHat(this.wornIds, this.s.items);
    const pick = (plain: Part | undefined, plainTex: string, under: Part | undefined, underTex: string): Shown | undefined =>
      hat && under ? { part: under, tex: t[underTex] } : plain ? { part: plain, tex: t[plainTex] } : undefined;
    const main = pick(it, 'main', it.underHat?.main, 'hat_main');
    const fr = this.s.itemFrames[id];
    if (main && fr) main.tex = fr[this.loopAt[slot] ?? 0];
    return [main, pick(it.back, 'back', it.underHat?.back, 'hat_back')];
  }

  private apply() {
    const f = this.current;
    const idx = this.s.sheet.tags[this.tag].from + this.frame;
    // Sleeves come from the recoloured set below, never the raw mask.
    for (const g of this.s.sheet.groups) if (this.layers[g] && g !== 'sleeves') this.layers[g].texture = this.s.cells[idx][g];
    const sl = this.layers.sleeves;
    if (sl) {
      sl.visible = !!this.sleeves;
      if (this.sleeves) sl.texture = this.sleeves.cells[idx];
    }
    for (const slot of Object.keys(LAYERS) as Slot[]) {
      const [main, back] = this.partsOf(slot);
      const show = (layer: string | undefined, s: Shown | undefined) => {
        const sp = layer ? this.layers[layer] : undefined;
        if (!sp) return;
        sp.visible = !!s;
        if (!s) return;
        sp.texture = s.tex;
        const at = placeItem(s.part, slot, f, this.s.sheet.spots);
        sp.position.set(at.x, at.y);
      };
      show(LAYERS[slot].main, main);
      show(LAYERS[slot].back, back);
      if (slot === 'deskAction' && main && f.hideDesk) this.layers[LAYERS[slot].main].visible = false;
    }
    this.onFrame(this);
  }
}
