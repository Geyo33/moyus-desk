// Points for a passed exam (game-design spec § Rewards and shop). Pure.
import { PERFECT_BONUS, POINTS_PER_EXERCISE } from '../config';

export const isPerfect = (score: number): boolean => score >= 1;

/** round(score × graded × POINTS_PER_EXERCISE); a perfect score adds PERFECT_BONUS of that, rounded down (perfect 10 → 62). */
export function examPoints(score: number, graded: number): number {
  // + 1e-9: a half point computed as 10.4999… still rounds up (same tolerance as isPass).
  const base = Math.round(score * graded * POINTS_PER_EXERCISE + 1e-9);
  return isPerfect(score) ? base + Math.floor(base * PERFECT_BONUS) : base;
}
