// Cycle drawing (game-design spec § Study cycle and exam). Pure: no DB, no UI.
import type { Exercise, Topic } from '../topics/schema';

export type Rng = () => number;

/** Small seeded PRNG, [0, 1). Tests pass a seed; the app passes Math.random. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How much each difficulty step pushes an exercise later in the cycle (random part is 0–1). */
const DIFFICULTY_WEIGHT = 0.25;

/** Shuffled with easier ones a bit more likely early (sort by random + small difficulty weight). */
export function orderByDifficulty<T extends { difficulty: number }>(xs: T[], rng: Rng): T[] {
  return xs
    .map((x) => ({ x, key: rng() + DIFFICULTY_WEIGHT * (x.difficulty - 1) }))
    .sort((a, b) => a.key - b.key)
    .map((e) => e.x);
}

/** The exercises a cycle may hold: open ones only when a provider is connected (`withOpen`). */
export function playable(topic: Topic, withOpen: boolean): Exercise[] {
  return withOpen ? topic.exercises : topic.exercises.filter((e) => e.type !== 'open');
}

/** Every playable exercise once, as originals, in `orderByDifficulty` order. */
export function drawCycle(topic: Topic, rng: Rng, withOpen = false): { exerciseId: string; variantIndex: number }[] {
  return orderByDifficulty(playable(topic, withOpen), rng).map((e) => ({ exerciseId: e.id, variantIndex: 0 }));
}
