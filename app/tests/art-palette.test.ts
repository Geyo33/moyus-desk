import { describe, expect, it } from 'vitest';
import { PALETTE } from '../tools/palette.mjs';

const names = PALETTE.map(([n]) => n);
const hexOf = Object.fromEntries(PALETTE);

describe('palette', () => {
  it('has exactly 26 unique colours', () => {
    expect(PALETTE).toHaveLength(26);
    expect(new Set(PALETTE.map(([, h]) => h)).size).toBe(26);
  });

  it('uses the warm grey body colours', () => {
    expect(hexOf).toMatchObject({
      outline: '3a3230', white: 'ffffff', skin: 'efedea', grey1: 'dcd8d3', grey2: 'c2bcb5', grey3: '9b948c',
    });
  });

  it('drops the lavenders and gray', () => {
    for (const n of ['lav1', 'lav2', 'lav3', 'gray']) expect(names).not.toContain(n);
  });
});
