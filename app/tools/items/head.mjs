// Head items on the neutral 64×64 frame (crown at 32,11), cropped with the crown pivot. Facing left,
// light from the top left. A hat's bottom edge must cover row 15 across the head (x 22–45): hair worn under a
// hat starts there (items/hair.mjs). Headphones keep the full hair, so they're drawn to sit over any style.
// Letters per item key; `o` is always the outline.
import { Canvas, Mask } from '../png.mjs';
import { C } from '../palette.mjs';
import { grid } from '../grid.mjs';

const X0 = 17;
const W = 64, H = 64;

// ---- beanie (Simple): red knit with curved ribs, ribbed cuff, pompom ----
const BEANIE_KEY = { o: 'outline', r: 'red1', R: 'red2', p: 'pink', w: 'white', g: 'grey1', G: 'grey2' };
const BEANIE_Y = 0;
const BEANIE = [
  '...............ooo................', // 0
  '..............owwwo...............', // 1
  '.............owwwwwo..............', // 2
  '.............owwwwwwo.............', // 3
  '...........ooowwwwgoo.............', // 4
  '........ooopppowwworRooo..........', // 5
  '......oopppRrRroooRrRRRRoo........', // 6
  '.....oppRrRrrRrrRrRrrRRRRRo.......', // 7
  '...ooprRrrRrrRrrRrRrrRrRRRRoo.....', // 8
  '...oprrRrrRrrRrrRrRrrRrRRRRRo.....', // 9
  '..oprrRrrRrrRrrrRrrRrrRrRRRRRo....', // 10
  '.oprrrRrrRrrRrrrRrrRrrRrRRRRRRo...', // 11
  '.oRrrRrrrRrrRrrrRrrRrrRrRRRRRRo...', // 12
  '.oooooooooooooooooooooooooooooo...', // 13
  '.oppRppRppRppRppRppRppRppRpRRRRo..', // 14
  '.orrRrrRrrRrrRrrRrrRrrRrrRrRRRRo..', // 15
  '.orrRrrRrrRrrRrrRrrRrrRrrRrRRRRo..', // 16
  '.orrRrrRrrRrrRrrRrrRrrRrrRrRRRRo..', // 17
  '..ooooooooooooooooooooooooooooo...', // 18
];
export const drawBeanie = () => grid(BEANIE, BEANIE_KEY, { x: X0, y: BEANIE_Y });

// ---- baseball cap (Simple): peak forward (to the left), six-panel crown, button ----
const CAP_KEY = { o: 'outline', b: 'blue', n: 'navy1', N: 'navy2', w: 'white', g: 'grey1' };
const CAP_Y = 5;
const CAP = [
  '.......................oooooooooo..............', // 5
  '....................ooowwwbnbbbbnooo...........', // 6
  '...................owwwbbbbnbbbbbnnno..........', // 7
  '..................owbbbbbbnbbbbbbbnnno.........', // 8
  '.................owbbbbbbbnbbbbbbbnnnno........', // 9
  '................obbbbbbbbbnbbbbbbbbnnnno.......', // 10
  '................obbbbbbbbbnbbbbbbbbnnnno.......', // 11
  '...............obbbbbbbbbbnbbbbbbbbnnnnno......', // 12
  '...............obbbbbbbbbbnbbbbbbbbnnnnno......', // 13
  '.........oooooobbbbbbbbbbbnbbbbbbbbnnnnnno.....', // 14
  '......ooobbbbboooooooooooooooooooooooooooo.....', // 15
  '....oobbbbbnnnnnnnnnnno........................', // 16
  '...onnnnnnnoooooooooooo........................', // 17
  '....ooooooo....................................', // 18
];
export const drawBallCap = () => grid(CAP, CAP_KEY, { x: 4, y: CAP_Y });

// ---- headphones (Nice, keep hair): band over the top, cushioned cups at ear height ----
const PHONES_KEY = { o: 'outline', p: 'pink', r: 'red1', R: 'red2', c: 'paper1', C: 'paper2', g: 'grey2' };
const PHONES_Y = 8;
const PHONES = [
  '.................oooo................', // 8
  '.............ooooCCCCoooo............', // 9
  '...........oocccggggggCCCoo..........', // 10
  '..........occgggoooooogggCCo.........', // 11
  '.........occgooo......ooogCCo........', // 12
  '........occgo............ogCCo.......', // 13
  '.......occgo..............ogCCo......', // 14
  '......occgo................ogCCo.....', // 15
  '......occo..................oCCo.....', // 16
  '.....occo....................oCCo....', // 17
  '.....occo....................oCCo....', // 18
  '.....ggo......................ogg....', // 19
  '....oggo......................oooo...', // 20
  '....oooo.....................oopcpo..', // 21
  '....oro.....................oopcppo..', // 22
  '....oro.....................oopcpppo.', // 23
  '...opro.....................ooppppro.', // 24
  '....oro.....................ooppppro.', // 25
  '....oro.....................ooppppro.', // 26
  '....oo......................ooppppo..', // 27
  '.............................oopppo..', // 28
  '..............................oooo...', // 29
];
export const drawHeadphones = () => grid(PHONES, PHONES_KEY, { x: X0 - 3, y: PHONES_Y });

// ---- graduation cap (milestone, first pass): shapes ----
export function drawGradCap() {
  const c = new Canvas(W, H);
  const band = new Mask(W, H).rect(21, 11, 45, 15);
  band.remove(21, 15); // the right corner stays square: it hides hair worn under the cap at (45, 15)
  band.paint(c, C.outline, (x) => (x > 41 ? C.navy2 : C.navy1));
  new Mask(W, H).polygon([[50, 9.5], [33, 3.5], [15, 8.5], [32, 14.5]]).paint(c, C.outline, (x, y) => (y >= 11 ? C.navy2 : C.navy1));
  c.set(33, 8, C.gold); // button
  // tassel: along the board to the back (right) corner, then hanging down behind the head
  for (let x = 34; x <= 48; x++) c.set(x, 8 + Math.round((x - 34) / 14), C.yellow);
  for (let y = 10; y <= 15; y++) c.set(49, y, C.yellow);
  for (const x of [48, 49, 50]) c.set(x, 16, C.gold);
  c.set(49, 17, C.gold);
  return c;
}
