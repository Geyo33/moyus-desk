// Scene geometry. Pixel art stays sharp only at a whole number of *physical* pixels per
// sprite pixel, so the CSS size is derived from that, at any Windows display scaling.

export const SCENE_W = 192;
export const SCENE_H = 108;
/** The 64×64 character frame sits at the scene's right edge, on the bottom. */
export const CHAR_X = 128;
/** Card margin around the scene, in CSS px. */
export const CARD_MARGIN = 8;

/**
 * Offered scene widths, in CSS px. The minimum keeps room for the question bubble (HTML, not pixel
 * art): a free left side ≥ 160 × 135 CSS px. Smaller windows wait for the compact mode.
 */
export const MIN_CSS_W = 240;
export const MAX_CSS_W = 700;

/** A size the screen can show sharply: `phys` whole physical px per sprite px, and the scene in CSS px. */
export type Step = { phys: number; cssW: number; cssH: number };

const step = (phys: number, dpr: number): Step => ({ phys, cssW: (SCENE_W * phys) / dpr, cssH: (SCENE_H * phys) / dpr });

/**
 * The steps to offer at this display scaling, smallest first. Steps are physical because only a
 * whole number of physical px per sprite px stays sharp (at 125 %, ×1.5 is fine: 2 physical px).
 */
export function sizeSteps(dpr: number): Step[] {
  const steps: Step[] = [];
  for (let phys = 1; phys <= 8; phys++) {
    const s = step(phys, dpr);
    if (s.cssW >= MIN_CSS_W && s.cssW <= MAX_CSS_W) steps.push(s);
  }
  return steps.length ? steps : [step(Math.max(1, Math.round(2 * dpr)), dpr)];
}

/**
 * The offered step nearest to `size` (CSS px per sprite px, the saved setting); a tie goes to the
 * smaller step. Floating point: 1.6 and 2.4 around 2 differ by ~1e-16, so ties use a tolerance.
 */
export function pickStep(size: number, dpr: number): Step {
  let best: Step | undefined;
  let bestD = Infinity;
  for (const s of sizeSteps(dpr)) {
    const d = Math.abs(s.phys / dpr - size);
    if (d < bestD - 1e-9) {
      best = s;
      bestD = d;
    }
  }
  return best!;
}

/** Where Moyu's 64×64 frame starts, in CSS px from the card's top-left (`px` = CSS px per sprite px). */
export function charFrameCss(px: number, marginCss: number): { left: number; top: number } {
  return { left: marginCss + CHAR_X * px, top: marginCss + (SCENE_H - 64) * px };
}

/**
 * Window size in physical px and the canvas offset in CSS px. The margin is a whole number of
 * physical px, so the canvas starts on a physical pixel and the sprite stays sharp.
 */
export function windowLayout(size: number, dpr: number): { physW: number; physH: number; marginCss: number } {
  const { phys } = pickStep(size, dpr);
  const marginPhys = Math.round(CARD_MARGIN * dpr);
  return {
    physW: SCENE_W * phys + 2 * marginPhys,
    physH: SCENE_H * phys + 2 * marginPhys,
    marginCss: marginPhys / dpr,
  };
}

type Pt = { x: number; y: number };

/** A press that moves farther than this is a drag, not a click. */
export function exceededDragThreshold(a: Pt, b: Pt, px = 4): boolean {
  return Math.hypot(b.x - a.x, b.y - a.y) > px;
}
