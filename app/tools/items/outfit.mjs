// Outfits: the torso part on the neutral frame (torso ellipse centre 35,44, radii 7×9; visible above the
// desk, y 36–47), cropped with the body-anchor pivot, plus 3 sleeve colours (light, mid, shade) that
// recolour the sheet's sleeve mask. Sleeves are plain; patterns go on the torso part only.
// Letters per item key; `o` is always the outline.
import { grid } from '../grid.mjs';
import { C } from '../palette.mjs';

const X0 = 26;
/** Palette colour names → #rrggbb, for the sleeves. @param {string[]} names */
const hexOf = (names) => names.map((n) => '#' + C[n].slice(0, 3).map((/** @type {number} */ v) => v.toString(16).padStart(2, '0')).join(''));

// ---- T-shirt (Simple): plain, crew neck ----
const TEE_KEY = { o: 'outline', l: 'green', m: 'green', d: 'teal' };
const TEE_Y = 37;
const TEE = [
  '.............d.....', // 37
  '...ddd.....dddo....', // 38
  '...omdddddddmdo....', // 39
  '...ommmmmmmmmdo....', // 40
  '..ommmmmmmmmmddo...', // 41
  '..ommmmmmmmmmddo...', // 42
  '..ommmmmmmmmmddo...', // 43
  '..ommmmmmmmmmddo...', // 44
  '..ommmmmmmmmmddo...', // 45
  '..ommmmmmmmmmddo...', // 46
  '...ommmmmmmmmdo....', // 47
  '...ommmmmmmmmdo....', // 48
  '...ommmmmmmmmdo....', // 49
  '....ommmmmmmmo.....', // 50
  '.....oommmmoo......', // 51
  '.......oooo........', // 52
];
export const TEE_SLEEVES = hexOf(['green', 'green', 'teal']);
export const drawTee = () => grid(TEE, TEE_KEY, { x: X0, y: TEE_Y });

// ---- knit sweater (Nice): burgundy knit, a white shirt collar showing ----
const SWEATER_KEY = { o: 'outline', l: 'red1', m: 'red2', d: 'wood4', w: 'white', g: 'grey1', p: 'paper2' };
const SWEATER_Y = 35;
const SWEATER = [
  '.......oooo........', // 35
  '.....oolmlmoo......', // 36
  '....omlmlmlmlo.....', // 37
  '...ollmmmmmmmdo....', // 38
  '...ollmmmmmmmdo....', // 39
  '...ollmmmmmmmdo....', // 40
  '..oplpmpmpmpmpdo...', // 41
  '..olllmmmmmmmddo...', // 42
  '..olllmmmmmmmddo...', // 43
  '..ommmmmmmmmmddo...', // 44
  '..ommmmmmmmmmddo...', // 45
  '..ommmmmmmmmmddo...', // 46
  '...ommmmmmmmmdo....', // 47
  '...ommmmmmmmmdo....', // 48
  '...ommmmmmmmmdo....', // 49
  '....ommmmmmmmo.....', // 50
  '.....oommmmoo......', // 51
  '.......oooo........', // 52
];
export const SWEATER_SLEEVES = hexOf(['red1', 'red2', 'wood4']);
export const drawSweater = () => grid(SWEATER, SWEATER_KEY, { x: X0, y: SWEATER_Y });

// ---- school blazer (milestone: 5 exams passed): navy, white shirt, red tie ----
const BLAZER_KEY = { o: 'outline', b: 'blue', n: 'navy1', N: 'navy2', w: 'white', r: 'red1', R: 'red2' };
const BLAZER_Y = 35;
const BLAZER = [
  '.......oooo........', // 35
  '.....oowwwooo......', // 36
  '....oowwrwonno.....', // 37
  '...obowwrwonnNo....', // 38
  '...obowrrRonnNo....', // 39
  '...obborrRonnNo....', // 40
  '..obbborrRonnNNo...', // 41
  '..obbborrRonnNNo...', // 42
  '..obbbowronnnNNo...', // 43
  '..onnnowwonnnNNo...', // 44
  '..onnnnowonnnNNo...', // 45
  '..onnnnowonnnNNo...', // 46
  '...onnnnnnnnnNo....', // 47
  '...onnnnnnnnnNo....', // 48
  '...onnnnnnnnnNo....', // 49
  '....onnnnnnnno.....', // 50
  '.....oonnnnoo......', // 51
  '.......oooo........', // 52
];
export const BLAZER_SLEEVES = hexOf(['blue', 'navy1', 'navy2']);
export const drawBlazer = () => grid(BLAZER, BLAZER_KEY, { x: X0, y: BLAZER_Y });
