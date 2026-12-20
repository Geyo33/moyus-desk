// The one shared palette (26 colours) for the companion and every cosmetic.
// Source of truth: this file. `npm run art` (its build step) writes art/palette.gpl and art/palette.hex.
// Reserved marker colours (anchors layer only, never in visible art) are below.

export const PALETTE = [
  // Character: warm grey body; pure white kept for eye whites and highlights
  ['outline', '3a3230'],   // warm brown-grey outline, reads on light and dark wallpapers
  ['white', 'ffffff'],
  ['skin', 'efedea'],
  ['grey1', 'dcd8d3'],     // warm grey shading, light → dark
  ['grey2', 'c2bcb5'],
  ['grey3', '9b948c'],
  ['blush', 'f5a3b8'],
  // Desk
  ['wood1', 'd9a26c'],
  ['wood2', 'b07848'],
  ['wood3', '7f5036'],
  ['wood4', '553326'],
  ['paper1', 'fdf6e3'],
  ['paper2', 'e6d8b8'],
  // Accents for cosmetics
  ['red1', 'e0566a'],
  ['red2', 'a8344f'],
  ['orange', 'f08a4b'],
  ['yellow', 'f6c85f'],
  ['gold', 'c9902e'],
  ['green', '6cbf74'],
  ['teal', '4aa8a6'],
  ['blue', '4f7cd6'],
  ['navy1', '3a4a8a'],
  ['navy2', '26305e'],
  ['pink', 'e77fb3'],
  // Chalkboard (the progress board): the board and dim chalk
  ['board', '2f4a3e'],
  ['chalkDim', '6f8a7c'],
];

// Marker colours used only in `anchors` layers. One pixel per anchor per frame.
export const MARKERS = {
  ff00ff: 'head', // where a hat's pivot goes (crown of the head)
  '00ffff': 'hand', // reserved for held items (unused)
  ffff00: 'body', // where an outfit's pivot goes (top centre of the torso)
};

export const C = Object.fromEntries(PALETTE.map(([n, h]) => [n, hexToRgba(h)]));
export const MARKER_RGBA = Object.fromEntries(Object.entries(MARKERS).map(([h, n]) => [n, hexToRgba(h)]));

/** @param {string} h 6-digit hex, no # @returns {number[]} */
export function hexToRgba(h) {
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
}
