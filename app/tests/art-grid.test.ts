import { describe, expect, it } from 'vitest';
import { grid } from '../tools/grid.mjs';
import { C } from '../tools/palette.mjs';

describe('grid', () => {
  it('maps letters to palette colours at the offset; dots are transparent', () => {
    const c = grid(['ab', '.a'], { a: 'red1', b: 'outline' }, { x: 10, y: 5 });
    expect([c.w, c.h]).toEqual([64, 64]);
    expect(c.get(10, 5)).toEqual(C.red1);
    expect(c.get(11, 5)).toEqual(C.outline);
    expect(c.get(10, 6)[3]).toBe(0);
    expect(c.get(11, 6)).toEqual(C.red1);
    expect(c.get(9, 5)[3]).toBe(0);
  });

  it('spaces are transparent too', () => {
    expect(grid([' a'], { a: 'red1' }, { x: 0, y: 0 }).get(0, 0)[3]).toBe(0);
  });

  it('throws on an unknown letter', () => {
    expect(() => grid(['az'], { a: 'red1' }, { x: 0, y: 0 })).toThrow(/unknown letter 'z'/);
  });

  it('throws on a key value that is not a palette colour', () => {
    expect(() => grid(['a'], { a: 'nope' }, { x: 0, y: 0 })).toThrow(/palette/);
  });

  it('throws on ragged rows', () => {
    expect(() => grid(['aa', 'a'], { a: 'red1' }, { x: 0, y: 0 })).toThrow(/ragged/);
  });

  it('throws on a pixel outside the canvas', () => {
    expect(() => grid(['aa'], { a: 'red1' }, { x: 63, y: 0 })).toThrow(/outside/);
  });

  it('takes a custom canvas size', () => {
    const c = grid(['a'], { a: 'red1' }, { x: 150, y: 90 }, 192, 108);
    expect([c.w, c.h]).toEqual([192, 108]);
    expect(c.get(150, 90)).toEqual(C.red1);
  });
});
