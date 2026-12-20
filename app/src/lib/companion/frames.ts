// Frame timing for one tag, kept apart from the renderer so it can be tested without Pixi. Pure.

export type SheetTag = { from: number; to: number; durations: number[]; loop: boolean; next: string | null };
/** 'next': the tag finished and chains to `next`; 'hold': finished, stays on its last frame. */
export type Advance = { frame: number; elapsed: number; end: 'next' | 'hold' | null };

/** Moves `deltaMS` forward from (frame, elapsed). Bounded even for a delta of minutes (hidden window). */
export function advance(t: SheetTag, frame: number, elapsed: number, deltaMS: number): Advance {
  const n = t.to - t.from + 1;
  if (t.loop) {
    const total = t.durations.reduce((s, d) => s + d, 0);
    if (total > 0) deltaMS %= total;
  }
  elapsed += deltaMS;
  while (elapsed >= t.durations[frame]) {
    elapsed -= t.durations[frame];
    if (frame < n - 1) frame++;
    else if (t.loop) frame = 0;
    else return { frame, elapsed: 0, end: t.next ? 'next' : 'hold' };
  }
  return { frame, elapsed, end: null };
}

/**
 * How long a dev preview of `tag` runs: one pass of it and of each tag it chains to, when the chain
 * ends in a loop (which never ends by itself). Null when the chain ends in a one-shot (its end is reported).
 */
export function previewLength(tags: Record<string, SheetTag>, tag: string): number | null {
  let total = 0;
  const seen = new Set<string>();
  for (let t: string | null = tag; t && !seen.has(t); ) {
    seen.add(t);
    const s: SheetTag = tags[t];
    total += s.durations.reduce((a, d) => a + d, 0);
    if (s.loop) return total;
    t = s.next;
  }
  return null;
}

/** Tallest texture made at runtime: every GPU takes 4096 (8192 fails on D3D10-class ones). */
export const MAX_TEX = 4096;

/** Where cell `i` goes when S×S cells are packed down columns of at most MAX_TEX px. */
export function packCell(i: number, S: number): { x: number; y: number } {
  const perCol = Math.floor(MAX_TEX / S);
  return { x: Math.floor(i / perCol) * S, y: (i % perCol) * S };
}

/** Size of a canvas holding `n` cells packed by packCell. */
export function packSize(n: number, S: number): { w: number; h: number } {
  const perCol = Math.floor(MAX_TEX / S);
  return { w: Math.ceil(n / perCol) * S, h: Math.min(n, perCol) * S };
}
