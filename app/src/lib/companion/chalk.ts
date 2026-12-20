// What the progress chalkboard says and where the chalk goes. Pure: the
// renderer draws the plan. tools/chalk.mjs lays out the same way for review renders (a test checks).

/** Cycle progress, a running exam's 0–100 %, or nothing (a clean board). */
export type BoardContent = { kind: 'cycle'; answered: number; total: number } | { kind: 'exam'; pct: number } | null;
/**
 * White glyph strip, top-aligned: each glyph's x and width; `h` tall unless it has its own `h`.
 * Keys `0`–`9`, `/`, `%`, `hourglass` (the exam icon), and `mo`, `yu` (摸鱼, 11 px, the clean board).
 */
export type ChalkFont = { image: string; h: number; glyphs: Record<string, { x: number; w: number; h?: number }> };
/** The board's writing area, scene px. */
export type BoardArea = { x: number; y: number; w: number; h: number };
/** Glyphs (top-left, scene px) and the bar: outline `w` wide, `fill` px of chalk inside it. */
export type ChalkPlan = { glyphs: { key: string; x: number; y: number }[]; bar: { x: number; y: number; w: number; fill: number } | null };

/** Px between glyphs, and between the text and the bar. */
const GAP = 1;
/** Px after a glyph: the exam icon stands clear of the number. */
const gapAfter = (key: string) => (key === 'hourglass' ? 3 : GAP);
const BAR_GAP = 3;
/** The bar's height: a 1 px dim outline around 2 rows of fill. */
export const BAR_H = 4;

const whole = (n: number) => Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
/** A count as written on the board: at most 99 (cycles are 10–40), so bad data can't run off it. */
const drawn = (n: number) => Math.min(99, whole(n));
const pctOf = (pct: number) => Math.min(100, whole(pct));

/** Px between 摸 and 鱼. */
const NAME_GAP = 2;

/** Glyph keys written on the board: with no topic, Moyu's name (摸鱼). */
export function boardText(c: BoardContent): string[] {
  if (!c) return ['mo', 'yu'];
  if (c.kind === 'exam') return ['hourglass', ...String(pctOf(c.pct)), '%'];
  return [...`${drawn(c.answered)}/${drawn(c.total)}`];
}

/** The same progress in words, for screen readers. */
export function boardLabel(c: BoardContent): string {
  if (!c) return '';
  return c.kind === 'exam' ? `Exam ${pctOf(c.pct)} %` : `${whole(c.answered)} of ${whole(c.total)} answered`;
}

function fraction(c: NonNullable<BoardContent>): number {
  if (c.kind === 'exam') return pctOf(c.pct) / 100;
  const total = whole(c.total);
  return total > 0 ? Math.min(1, whole(c.answered) / total) : 0;
}

/** The text centred at the top of the area, the bar under it; with no topic, 摸鱼 centred and no bar. */
export function chalkPlan(c: BoardContent, area: BoardArea, font: ChalkFont): ChalkPlan {
  const keys = boardText(c);
  const gap = (k: string) => (c ? gapAfter(k) : NAME_GAP);
  const width = keys.reduce((s, k, i) => s + font.glyphs[k].w + (i < keys.length - 1 ? gap(k) : 0), 0);
  let x = area.x + Math.floor((area.w - width) / 2);
  const y = c ? area.y : area.y + Math.floor((area.h - (font.glyphs[keys[0]].h ?? font.h)) / 2);
  const glyphs = keys.map((key) => {
    const g = { key, x, y };
    x += font.glyphs[key].w + gap(key);
    return g;
  });
  if (!c) return { glyphs, bar: null };
  const bar = { x: area.x, y: area.y + font.h + BAR_GAP, w: area.w, fill: Math.round((area.w - 2) * fraction(c)) };
  return { glyphs, bar };
}
