// Pixel grids: an item drawn pixel by pixel, one letter per palette colour, placed in a frame.
// `.` and space are transparent. Only palette colours are possible: the key maps letters to palette names.
import { Canvas } from './png.mjs';
import { C } from './palette.mjs';

/**
 * @param {string[]} rows the grid, top row first; all rows the same length
 * @param {Record<string, string>} key letter → palette colour name
 * @param {{ x: number, y: number }} at where the grid's top-left pixel goes
 * @param {number} [w] @param {number} [h] canvas size (default the 64×64 frame)
 */
export function grid(rows, key, at, w = 64, h = 64) {
  for (const [k, name] of Object.entries(key)) if (!C[name]) throw new Error(`grid: '${k}' → '${name}' is not a palette colour`);
  const c = new Canvas(w, h);
  const width = rows[0]?.length ?? 0;
  rows.forEach((row, dy) => {
    if (row.length !== width) throw new Error(`grid: ragged row ${dy} (${row.length} ≠ ${width})`);
    [...row].forEach((ch, dx) => {
      if (ch === '.' || ch === ' ') return;
      const name = key[ch];
      if (!name) throw new Error(`grid: unknown letter '${ch}' at ${dx},${dy}`);
      const x = at.x + dx, y = at.y + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) throw new Error(`grid: pixel ${x},${y} outside the ${w}×${h} canvas`);
      c.set(x, y, C[name]);
    });
  });
  return c;
}
