// Desk-left items (deskDecor spot, frame x 2–15, standing on the desk top at y 50), drawn as pixel grids
// and cropped with a bottom-centre pivot. Light from the top left. `o` is always the outline.
import { grid } from '../grid.mjs';

/** @param {string[]} rows @param {Record<string, string>} key @param {number} y */
const at = (rows, key, y) => grid(rows, key, { x: 1, y });

// ---- pencil cup (Simple): navy cup, a yellow pencil, a red pencil with an eraser, a green one leaning out ----
const CUP_KEY = { o: 'outline', y: 'yellow', Y: 'gold', l: 'paper2', k: 'wood4', r: 'red1', R: 'red2', g: 'grey2', p: 'pink', G: 'green', B: 'navy1', b: 'blue', n: 'navy2', w: 'paper1' };
const CUP_Y = 33;
const CUP = [
  '.......oo.......', // 33
  '....o.oppo......', // 34
  '...okooggo..o...', // 35
  '...ollorRo.oko..', // 36
  '...oyYorRo.olo..', // 37
  '...oyYorRooGBo..', // 38
  '...oyYorRooGBo..', // 39
  '...oyYorRoGBo...', // 40
  '...oyYorRoGBo...', // 41
  '...oyYorRoGBo...', // 42
  '...oyYorRoGBo...', // 43
  '...oooooooooo...', // 44
  '...owwwwwwwwo...', // 45
  '...obBBBBBnno...', // 46
  '...obBBBBBnno...', // 47
  '...obyyyyyyno...', // 48
  '...obBBBBBnno...', // 49
  '...oooooooooo...', // 50
];
export const drawPencilCup = () => at(CUP, CUP_KEY, CUP_Y);

// ---- desk lamp (Nice): teal, the shade leaning toward Moyu, a warm bulb ----
const LAMP_KEY = { o: 'outline', l: 'green', m: 'teal', d: 'navy1', g: 'grey3', y: 'yellow', w: 'white' };
const LAMP_Y = 20;
const LAMP = [
  '....oo...........', // 20
  '...omloo.........', // 21
  '..ommmllo........', // 22
  '..ommmmlloo......', // 23
  '...ommmmlllo.....', // 24
  '...odmmmmlllo....', // 25
  '....odmmmmlllo...', // 26
  '.....odmmmmloyo..', // 27
  '.....oddmmmwyo...', // 28
  '....ogoddmwyo....', // 29
  '....ogoodoyo.....', // 30
  '....ogo.oyo......', // 31
  '....ogo..o.......', // 32
  '....ogo..........', // 33
  '....ogo..........', // 34
  '...ogo...........', // 35
  '...ogo...........', // 36
  '...oddo..........', // 37
  '...ogo...........', // 38
  '...ogo...........', // 39
  '....ogo..........', // 40
  '....ogo..........', // 41
  '....ogo..........', // 42
  '....ogo..........', // 43
  '....ogo..........', // 44
  '.....ogo.........', // 45
  '.....ogo.........', // 46
  '....ooglooo......', // 47
  '...ollllmddo.....', // 48
  '..ommmmmmdddo....', // 49
  '...ommmmmddo.....', // 50
  '....ooooooo......', // 51
];
export const drawDeskLamp = () => at(LAMP, LAMP_KEY, LAMP_Y);

// ---- potted plant (milestone: 7 days in a row): leaves in a terracotta pot ----
const PLANT_KEY = { o: 'outline', g: 'green', G: 'teal', l: 'orange', r: 'wood2', R: 'wood3' };
const PLANT_Y = 31;
const PLANT = [
  '.......o........', // 31
  '......ogo.......', // 32
  '......ogo.......', // 33
  '.....oggo...o...', // 34
  '..o..oggo..ogo..', // 35
  '.ogo.ogggooggo..', // 36
  '.oggogggGogggo..', // 37
  '.ogggggGGgggGo..', // 38
  '.ogggGGGoggGGo..', // 39
  '..ogGGGGggGGo...', // 40
  '..ogggGGggggo...', // 41
  '...ooGGGggGGGo..', // 42
  '..ooooooooooo...', // 43
  '..ollrrrrrrro...', // 44
  '..ooooooooooo...', // 45
  '...olrrrrRRo....', // 46
  '...olrrrrRRo....', // 47
  '...olrrrrRRo....', // 48
  '...olrrrrRRo....', // 49
  '...ooooooooo....', // 50
];
export const drawPlant = () => at(PLANT, PLANT_KEY, PLANT_Y);

// ---- book stack (milestone: a whole series completed): three finished books, ribbon bookmarks ----
// Page ends on the left (light from the top left), a band on each spine.
const BOOKS_KEY = { o: 'outline', w: 'paper1', p: 'paper2', y: 'yellow', G: 'gold', m: 'teal', n: 'navy1', r: 'red1', R: 'red2', k: 'pink', Y: 'yellow' };
const BOOKS_Y = 37;
const BOOKS = [
  '...ooooooooooo..', // 37 top book: yellow, gold band
  '...owyyyyyGyyo..', // 38
  '...opyyyyyGyyo..', // 39
  '...opGGGGGGGGo..', // 40
  '..ooooooooookoo.', // 41 middle book: teal, yellow band; pink ribbon from the top book
  '..owmmmyymmmkmo.', // 42
  '..opmmmyymmmmmo.', // 43
  '..opnnnnnnnnnno.', // 44
  '.ooooYooooooooo.', // 45 bottom book: red, paper band; yellow ribbon from the middle book
  '.owrYrrwwrrrrro.', // 46
  '.oprYrrwwrrrrro.', // 47
  '.oprrrrwwrrrrro.', // 48
  '.opRRRRRRRRRRRo.', // 49
  '.oooooooooooooo.', // 50
];
export const drawBookStack = () => at(BOOKS, BOOKS_KEY, BOOKS_Y);
