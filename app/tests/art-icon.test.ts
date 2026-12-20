import { describe, expect, it } from 'vitest';
import { drawFish, iconSizes, writeIco, ICO_SIZES } from '../tools/icon.mjs';
import { PALETTE, hexToRgba } from '../tools/palette.mjs';
import { Canvas } from '../tools/png.mjs';

const palette = new Set(PALETTE.map(([, h]) => hexToRgba(h).join()));

describe('app icon', () => {
  it.each([16, 20, 24, 32] as const)('the %i px fish is n×n and uses palette colours only', (n) => {
    const c = drawFish(n);
    expect([c.w, c.h]).toEqual([n, n]);
    let opaque = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const p = c.get(x, y);
        if (p[3] === 0) continue;
        opaque++;
        expect(palette.has(p.join())).toBe(true);
      }
    expect(opaque).toBeGreaterThan(n * n * 0.3);
  });

  it('bigger sizes are whole-number scales of the drawn ones', () => {
    const sizes = iconSizes();
    const check = (size: number, base: 16 | 20 | 24 | 32, k: number, off = 0) => {
      const big = sizes.get(size)!;
      const src = drawFish(base);
      expect([big.w, big.h]).toEqual([size, size]);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const sx = Math.floor((x - off) / k), sy = Math.floor((y - off) / k);
          const want = x < off || y < off || sx >= base || sy >= base ? [0, 0, 0, 0] : src.get(sx, sy);
          expect(big.get(x, y)).toEqual(want);
        }
    };
    check(256, 32, 8);
    check(48, 24, 2);
    check(20, 20, 1);
    check(40, 20, 2);
  });

  it('writes an ICO holding each size as a PNG', () => {
    const sizes = iconSizes();
    const buf = writeIco(ICO_SIZES.map((n) => ({ size: n, png: sizes.get(n)!.toPng() })));
    expect(buf.readUInt16LE(0)).toBe(0);
    expect(buf.readUInt16LE(2)).toBe(1);
    expect(buf.readUInt16LE(4)).toBe(ICO_SIZES.length);
    ICO_SIZES.forEach((n, i) => {
      const e = 6 + i * 16;
      expect(buf[e]).toBe(n === 256 ? 0 : n);
      expect(buf[e + 1]).toBe(n === 256 ? 0 : n);
      expect(buf.readUInt16LE(e + 6)).toBe(32);
      const size = buf.readUInt32LE(e + 8), off = buf.readUInt32LE(e + 12);
      const png = Canvas.fromPng(buf.subarray(off, off + size));
      expect([png.w, png.h]).toEqual([n, n]);
    });
    expect(ICO_SIZES).toEqual([16, 20, 24, 32, 40, 48, 64, 256]);
  });
});
