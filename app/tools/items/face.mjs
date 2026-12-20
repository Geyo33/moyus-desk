// Face items on the neutral 64×64 frame (crown at 32,11), cropped with the crown pivot. Eyes: far x 23–29,
// near x 32–39, y 20–28; blush on the cheeks at y 29–30. Face items leave the eye whites visible.
// Letters per item key; `o` is always the outline.
import { grid } from '../grid.mjs';

const X0 = 17;

// ---- round glasses (Simple): thin brown frames, a glint on each lens ----
const ROUND_KEY = { f: 'wood4', w: 'white' };
const ROUND_Y = 19;
const ROUND = [
  '.......ffff.....ffffff............', // 19
  '......f....f...ff....ff...........', // 20
  '.....f.w....f..fww....f...........', // 21
  '.....f......fff........f..........', // 22
  '...fff......f.f........ffffff.....', // 23
  '.....f......f.f........f..........', // 24
  '.....f......f.f........f..........', // 25
  '.....f......f.f........f..........', // 26
  '......f....f...f......f...........', // 27
  '......ff..ff...ff....ff...........', // 28
  '........ff.......ffff.............', // 29
];
export const drawRoundGlasses = () => grid(ROUND, ROUND_KEY, { x: X0, y: ROUND_Y });

// ---- star glasses (milestone: first perfect score): gold star-shaped frames ----
const STAR_KEY = { o: 'outline', y: 'yellow', g: 'gold' };
const STAR_Y = 16;
const STAR = [
  '..................o...............', // 16
  '........oo.......oyo..............', // 17
  '.......oyyo......oyyo.............', // 18
  '.......oyyo.....oy..yo............', // 19
  '....oooy..yoooooy...yooo..........', // 20
  '...oyyy....gggyy.....gggo.........', // 21
  '...oy.......gg..........goooo.....', // 22
  '...oy........gy.........gogggo....', // 23
  '....oy......goy........go.ooo.....', // 24
  '.....og....go.oy......go..........', // 25
  '.....og....go.og......go..........', // 26
  '.....og.gg.go.og......go..........', // 27
  '.....oggooggo.ogggggg.go..........', // 28
  '......oo..oo.oggoooooggo..........', // 29
  '..............oo.....oo...........', // 30
];
export const drawStarGlasses = () => grid(STAR, STAR_KEY, { x: X0, y: STAR_Y });

// ---- square glasses (Nice, option A): chunky navy frames ----
const SQUARE_KEY = { o: 'outline', n: 'navy1', w: 'white' };
const SQUARE_Y = 18;
const SQUARE = [
  '....ooooooooooooooooooooo.........', // 18
  '....onnnnnnnnoonnnnnnnnno.........', // 19
  '...nn........nn.........nnnnn.....', // 20
  '....n.ww.....nn.ww......n.........', // 21
  '....n.w......nn.w.......n.........', // 22
  '....n........nn.........n.........', // 23
  '....n........nn.........n.........', // 24
  '....n........nn.........n.........', // 25
  '....n........nn.........n.........', // 26
  '....n........nn.........n.........', // 27
  '....nnnnnnnnnnn.........n.........', // 28
  '..............nnnnnnnnnnn.........', // 29
];
export const drawSquareGlasses = () => grid(SQUARE, SQUARE_KEY, { x: X0, y: SQUARE_Y });

// ---- blush stickers (Nice, option B): little hearts on both cheeks ----
const BLUSH_KEY = { o: 'outline', p: 'pink', r: 'red1' };
const BLUSH_Y = 27;
const BLUSH = [
  '.....oo.oo..........oo.oo.........', // 27
  '....oppopro........oppopro........', // 28
  '....opppppo........opppppo........', // 29
  '.....oppro..........oppro.........', // 30
  '......oro............oro..........', // 31
  '.......o..............o...........', // 32
];
export const drawBlushStickers = () => grid(BLUSH, BLUSH_KEY, { x: X0, y: BLUSH_Y });
