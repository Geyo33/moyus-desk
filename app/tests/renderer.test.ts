// Companion: the end handshake (a one-shot holds, reports its end once, play() from the callback
// starts the next tag) and item layers. Stub sheet with empty textures (no GPU work).
import { expect, test, vi } from 'vitest';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Companion, type Sheet, type Sprites } from '../src/lib/companion/renderer';
import type { BoardInfo, ItemInfo } from '../src/lib/companion/items';
import { chalkPlan } from '../src/lib/companion/chalk';

const ORDER = ['item:background', 'board', 'chalk', 'item:hairBack', 'torso', 'item:outfit', 'head', 'item:face', 'item:bangs', 'item:head',
  'desk', 'item:deskDecor', 'item:deskAction', 'front', 'sleeves', 'fx'];
const GROUPS = ['torso', 'head', 'desk', 'front', 'sleeves', 'fx'];
const part = (image: string, w = 10, h = 10, px = 5, py = 5) => ({ image, w, h, pivot: { x: px, y: py } });
const glyphs = Object.fromEntries([...'0123456789/%'].map((k, i) => [k, { x: i * 5, w: 4 }]));
const FONT = { image: 'chalk-font.png', h: 6, glyphs: { ...glyphs, hourglass: { x: 60, w: 6 }, mo: { x: 67, w: 11, h: 11 }, yu: { x: 79, w: 9, h: 11 } } };
const BOARD: BoardInfo = { ...part('board.png', 192, 108, 0, 0), area: { x: 10, y: 60, w: 40, h: 13 }, chalk: { ink: '#fdf6e3', dim: '#6f8a7c' } };
const ROOM_BOARD: BoardInfo = { ...part('room.board.png', 192, 108, 0, 0), area: { x: 20, y: 50, w: 30, h: 13 }, chalk: { ink: '#ffffff', dim: '#9b948c' } };

function sprites(): Sprites {
  const tag = (from: number, to: number, loop: boolean, next: string | null = null) => ({
    from, to, durations: Array(to - from + 1).fill(100), loop, next,
  });
  const sheet: Sheet = {
    format: 'moyus-desk/sprite', version: 2, image: 'x.png', frameSize: 64,
    groups: GROUPS, drawOrder: ORDER, spots: { deskDecor: { x: 8, y: 50 }, deskAction: { x: 50, y: 50 } },
    tags: { idle: tag(0, 1, true), once: tag(2, 3, false), chain: tag(4, 4, false, 'idle'), twin: tag(0, 1, true) },
    frames: Array.from({ length: 5 }, (_, i) => ({
      tag: '', index: i, cells: Object.fromEntries(GROUPS.map((g) => [g, { x: 0, y: 0 }])),
      anchors: { head: { x: 33, y: 11 + i }, body: { x: 35, y: 35 + i } },
    })),
    board: BOARD,
    chalkFont: FONT,
  };
  const cells = sheet.frames.map(() => Object.fromEntries(GROUPS.map((g) => [g, Texture.EMPTY])));
  const items: Record<string, ItemInfo> = {
    beanie: { slot: 'head', ...part('beanie.png', 31, 19, 15, 11) },
    hair: { slot: 'hair', ...part('hair.png'), back: part('hair.back.png', 20, 20, 10, 10), underHat: { main: part('hair.hat.png', 10, 4, 5, 0) } },
    glasses: { slot: 'face', ...part('g.png') },
    shirt: { slot: 'outfit', ...part('s.png'), sleeves: ['#4f7cd6', '#3a4a8a', '#26305e'] },
    vest: { slot: 'outfit', ...part('v.png'), sleeves: null },
    plant: { slot: 'deskDecor', ...part('p.png', 7, 10, 3, 9) },
    room: { slot: 'background', ...part('r.png', 192, 108, 0, 0), board: ROOM_BOARD },
    mug: { slot: 'deskAction', ...part('mug.png', 7, 9, 3, 8), frames: [100, 100], moment: 'once' },
  };
  const itemTex = Object.fromEntries(Object.keys(items).map((id) => [id, { main: new Texture(), back: new Texture(), hat_main: new Texture() }]));
  const sleeveCells = vi.fn(() => {
    const set = { cells: sheet.frames.map(() => new Texture()), destroy: vi.fn() };
    return set;
  });
  const itemAlpha = Object.fromEntries(
    Object.values(items).flatMap((it) => [it, it.back, it.underHat?.main, it.underHat?.back]).filter((p) => !!p).map((p) => [p.image, new Uint8Array(p.w * p.h).fill(255)]),
  );
  const itemFrames = { mug: [new Texture(), new Texture()] };
  const boardTex = { '': new Texture(), room: new Texture() };
  const glyphTex = Object.fromEntries(Object.keys(FONT.glyphs).map((k) => [k, new Texture()]));
  return { sheet, cells, items, itemTex, itemFrames, itemAlpha, sleeveCells, boardTex, glyphTex };
}

const layer = (c: Companion, name: string) => c.view.children[ORDER.indexOf(name)] as Sprite;
const chalk = (c: Companion) => c.view.children[ORDER.indexOf('chalk')] as Container;
/** Scene px → frame coords (the view sits at CHAR_X, SCENE_H − 64). */
const OFF = { x: -128, y: -44 };

test('setBoard cycle: one tinted glyph sprite per key at the plan positions, then the bar; null writes 摸鱼, no bar', () => {
  const s = sprites();
  const c = new Companion(s);
  c.setBoard({ kind: 'cycle', answered: 12, total: 20 });
  const plan = chalkPlan({ kind: 'cycle', answered: 12, total: 20 }, BOARD.area, FONT);
  const kids = chalk(c).children;
  expect(kids).toHaveLength(plan.glyphs.length + 1);
  plan.glyphs.forEach((g, i) => {
    const sp = kids[i] as Sprite;
    expect(sp.texture).toBe(s.glyphTex[g.key]);
    expect([sp.x, sp.y]).toEqual([g.x + OFF.x, g.y + OFF.y]);
    expect(sp.tint).toBe(0xfdf6e3);
  });
  expect(kids.at(-1)).toBeInstanceOf(Graphics);
  expect(layer(c, 'board').texture).toBe(s.boardTex['']);
  c.setBoard(null);
  expect(chalk(c).children.map((k) => (k as Sprite).texture)).toEqual([s.glyphTex.mo, s.glyphTex.yu]);
});

test('setBoard with the same content does not rebuild the chalk', () => {
  const c = new Companion(sprites());
  c.setBoard({ kind: 'exam', pct: 40 });
  const first = chalk(c).children[0];
  c.setBoard({ kind: 'exam', pct: 40 });
  expect(chalk(c).children[0]).toBe(first);
  c.setBoard({ kind: 'exam', pct: 41 });
  expect(chalk(c).children[0]).not.toBe(first);
});

test("wearing a room shows its board and rewrites the chalk in its colours and area; off again: the default", () => {
  const s = sprites();
  const c = new Companion(s);
  c.setBoard({ kind: 'cycle', answered: 3, total: 10 });
  c.wear('background', 'room');
  expect(layer(c, 'board').texture).toBe(s.boardTex.room);
  const first = chalk(c).children[0] as Sprite;
  const g0 = chalkPlan({ kind: 'cycle', answered: 3, total: 10 }, ROOM_BOARD.area, FONT).glyphs[0];
  expect([first.x, first.y, first.tint]).toEqual([g0.x + OFF.x, g0.y + OFF.y, 0xffffff]);
  c.wear('background', null);
  expect(layer(c, 'board').texture).toBe(s.boardTex['']);
  expect((chalk(c).children[0] as Sprite).tint).toBe(0xfdf6e3);
});

test('play with keepFrame keeps frame and elapsed between tags of equal length; starts at 0 otherwise', () => {
  const c = new Companion(sprites());
  c.play('idle');
  c.update(150); // frame 1, 50 ms in
  c.play('twin', true);
  expect([c.tag, c.frame]).toEqual(['twin', 1]);
  c.update(50); // 100 ms on frame 1: wraps
  expect(c.frame).toBe(0);
  c.update(150);
  c.play('chain', true); // 1 frame vs 2: a normal start
  expect([c.tag, c.frame]).toEqual(['chain', 0]);
  c.play('idle');
  c.update(150);
  c.play('twin');
  expect(c.frame).toBe(0);
});

test('a one-shot holds its last frame and reports its end once', () => {
  const c = new Companion(sprites());
  const onEnd = vi.fn();
  c.onEnd = onEnd;
  c.play('once');
  c.update(250);
  expect([c.tag, c.frame]).toEqual(['once', 1]);
  expect(onEnd).toHaveBeenCalledExactlyOnceWith('once');
  c.update(1_000);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(c.frame).toBe(1);
});

test('play() from the end callback starts the next tag, which runs normally', () => {
  const c = new Companion(sprites());
  c.onEnd = () => c.play('idle');
  c.play('once');
  c.update(250);
  expect([c.tag, c.frame]).toEqual(['idle', 0]);
  c.update(150);
  expect(c.frame).toBe(1);
});

test('a chained tag moves to next without an end callback', () => {
  const c = new Companion(sprites());
  const onEnd = vi.fn();
  c.onEnd = onEnd;
  c.play('chain');
  c.update(150);
  expect(c.tag).toBe('idle');
  expect(onEnd).not.toHaveBeenCalled();
});

test('layers follow drawOrder; item layers and sleeves start hidden', () => {
  const c = new Companion(sprites());
  expect(c.view.children.length).toBeGreaterThanOrEqual(ORDER.length);
  for (const name of ORDER) expect(layer(c, name).label, name).toBe(name);
  for (const name of ORDER.filter((n) => n.startsWith('item:'))) expect(layer(c, name).visible, name).toBe(false);
  expect(layer(c, 'sleeves').visible).toBe(false);
});

test('wear places an item and follows the anchor on the next frame', () => {
  const s = sprites();
  const c = new Companion(s);
  c.wear('head', 'beanie');
  const hat = layer(c, 'item:head');
  expect([hat.visible, hat.texture, hat.x, hat.y]).toEqual([true, s.itemTex.beanie.main, 18, 0]);
  c.update(100); // idle frame 1: head anchor 1 px lower
  expect([hat.x, hat.y]).toEqual([18, 1]);
  c.wear('outfit', 'vest');
  expect([layer(c, 'item:outfit').x, layer(c, 'item:outfit').y]).toEqual([30, 31]);
  c.wear('deskDecor', 'plant');
  expect([layer(c, 'item:deskDecor').x, layer(c, 'item:deskDecor').y]).toEqual([5, 41]);
  c.wear('background', 'room');
  expect([layer(c, 'item:background').x, layer(c, 'item:background').y]).toEqual([-128, -44]);
  c.wear('head', null);
  expect(hat.visible).toBe(false);
  expect(c.worn()).toEqual({ outfit: 'vest', deskDecor: 'plant', background: 'room' });
});

test('hair swaps to underHat when a head item is worn and back', () => {
  const s = sprites();
  const c = new Companion(s);
  const bangs = layer(c, 'item:bangs'), back = layer(c, 'item:hairBack');
  c.wear('hair', 'hair');
  expect([bangs.texture, back.texture, back.visible]).toEqual([s.itemTex.hair.main, s.itemTex.hair.back, true]);
  c.wear('head', 'beanie');
  expect([bangs.texture, bangs.x, bangs.y]).toEqual([s.itemTex.hair.hat_main, 28, 11]);
  expect(back.texture).toBe(s.itemTex.hair.back); // no hat version of the back: it stays
  c.wear('head', null);
  expect(bangs.texture).toBe(s.itemTex.hair.main);
  // hat first, then hair
  const d = new Companion(s);
  d.wear('head', 'beanie');
  d.wear('hair', 'hair');
  expect(layer(d, 'item:bangs').texture).toBe(s.itemTex.hair.hat_main);
});

test('hair with a hat version of its back: back swaps and moves to its own pivot', () => {
  const s = sprites();
  s.items.hair.underHat!.back = part('hair.hat_back.png', 20, 16, 10, 4);
  s.itemTex.hair.hat_back = new Texture();
  const c = new Companion(s);
  const back = layer(c, 'item:hairBack');
  c.wear('hair', 'hair');
  c.wear('head', 'beanie');
  expect([back.texture, back.x, back.y]).toEqual([s.itemTex.hair.hat_back, 23, 7]);
  c.wear('head', null);
  expect([back.texture, back.x, back.y]).toEqual([s.itemTex.hair.back, 23, 1]);
});

test('the sleeves layer never shows the raw grey mask', () => {
  const s = sprites();
  const mask = s.sheet.frames.map(() => new Texture());
  s.cells.forEach((c, i) => (c.sleeves = mask[i]));
  const set: Texture[] = [];
  const desc = Object.getOwnPropertyDescriptor(Sprite.prototype, 'texture')!;
  const spy = vi.spyOn(Sprite.prototype, 'texture', 'set').mockImplementation(function (this: Sprite, t: Texture) {
    if (this.label === 'sleeves') set.push(t);
    desc.set!.call(this, t);
  });
  try {
    const c = new Companion(s);
    c.wear('outfit', 'shirt');
    c.play('once');
    c.update(100);
    c.wear('outfit', 'vest');
  } finally {
    spy.mockRestore();
  }
  expect(set.length).toBeGreaterThan(0);
  expect(set.some((t) => mask.includes(t))).toBe(false);
});

test('recolour runs once per outfit change, not per frame; the old set is destroyed', () => {
  const s = sprites();
  const c = new Companion(s);
  c.wear('outfit', 'shirt');
  for (let i = 0; i < 10; i++) c.update(100);
  expect(s.sleeveCells).toHaveBeenCalledOnce();
  expect(s.sleeveCells).toHaveBeenLastCalledWith(['#4f7cd6', '#3a4a8a', '#26305e']);
  const first = vi.mocked(s.sleeveCells).mock.results[0].value;
  c.wear('outfit', 'vest'); // sleeveless
  expect(s.sleeveCells).toHaveBeenCalledOnce();
  expect(first.destroy).toHaveBeenCalledOnce();
  expect(layer(c, 'sleeves').visible).toBe(false);
  c.wear('outfit', 'shirt');
  expect(s.sleeveCells).toHaveBeenCalledTimes(2);
  expect(layer(c, 'sleeves').visible).toBe(true);
});

test('sleeve texture follows the frame', () => {
  const s = sprites();
  const c = new Companion(s);
  c.wear('outfit', 'shirt');
  const set = vi.mocked(s.sleeveCells).mock.results[0].value;
  c.play('once'); // frames 2–3
  expect(layer(c, 'sleeves').texture).toBe(set.cells[2]);
  c.update(100);
  expect(layer(c, 'sleeves').texture).toBe(set.cells[3]);
});

test('itemHits covers worn head, hair bangs and face items, not the hair back part', () => {
  const s = sprites();
  const c = new Companion(s);
  expect(c.itemHits()).toEqual([]);
  c.wear('head', 'beanie');
  c.wear('hair', 'hair');
  c.wear('face', 'glasses');
  c.wear('deskDecor', 'plant');
  c.wear('background', 'room');
  expect(c.itemHits().map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([
    { x: 18, y: 0, w: 31, h: 19 },
    { x: 28, y: 11, w: 10, h: 4 }, // bangs under the hat
    { x: 28, y: 6, w: 10, h: 10 },
  ]);
  expect(c.itemHits()[1].alpha).toBe(s.itemAlpha['hair.hat.png']);
});

test('a head item that keeps hair leaves the full bangs on', () => {
  const s = sprites();
  s.items.phones = { slot: 'head', ...part('phones.png'), keepsHair: true };
  s.itemTex.phones = { main: new Texture() };
  s.itemAlpha['phones.png'] = new Uint8Array(100).fill(255);
  const c = new Companion(s);
  c.wear('hair', 'hair');
  c.wear('head', 'phones');
  expect(layer(c, 'item:bangs').texture).toBe(s.itemTex.hair.main);
});

test('a looping item shows the frame of the wall clock, also while a one-shot holds', () => {
  const s = sprites();
  const c = new Companion(s);
  c.wear('deskAction', 'mug');
  const sp = layer(c, 'item:deskAction');
  c.update(16, 0);
  expect(sp.texture).toBe(s.itemFrames.mug[0]);
  c.update(16, 150);
  expect(sp.texture).toBe(s.itemFrames.mug[1]);
  c.play('once');
  c.update(1_000, 250); // 'once' ends and holds
  expect(sp.texture).toBe(s.itemFrames.mug[0]);
  c.update(16, 1_120);
  expect(sp.texture).toBe(s.itemFrames.mug[1]);
  expect([sp.x, sp.y]).toEqual([50 - 3, 50 - 8]);
});

test('a hideDesk frame hides the desk action item; the next frame shows it again', () => {
  const s = sprites();
  s.sheet.frames[2].hideDesk = true; // first frame of 'once'
  const c = new Companion(s);
  c.wear('deskAction', 'mug');
  const sp = layer(c, 'item:deskAction');
  expect(sp.visible).toBe(true);
  c.play('once');
  expect(sp.visible).toBe(false);
  c.update(150, 0);
  expect(sp.visible).toBe(true);
  expect(layer(c, 'item:deskDecor').visible).toBe(false); // nothing worn there
});

test('deskItemRect: the worn desk action item where it stands, also on a hideDesk frame; null with none', () => {
  const s = sprites();
  s.sheet.frames[2].hideDesk = true;
  const c = new Companion(s);
  expect(c.deskItemRect()).toBeNull();
  c.wear('deskAction', 'mug');
  expect(c.deskItemRect()).toEqual({ x: 47, y: 42, w: 7, h: 9 });
  c.play('once');
  expect(c.deskItemRect()).toEqual({ x: 47, y: 42, w: 7, h: 9 });
  c.wear('deskAction', null);
  expect(c.deskItemRect()).toBeNull();
});
