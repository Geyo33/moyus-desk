// Retake and replay drawing (game-design spec § Retakes and series). Pure.
import { MIN_RETAKE_SIZE } from '../config';
import type { Exercise, Topic } from '../topics/schema';
import { orderByDifficulty, playable, type Rng } from './cycle';

/** Exercise id → variant indexes seen in any cycle of the topic (0 = original). */
export type UsedVariants = Map<string, Set<number>>;
export type DrawnItem = { exerciseId: string; variantIndex: number };
/** An exam item for the retake: missed = not passed (open items against their passMark). */
export type RetakeInput = { exerciseId: string; passed: boolean };

/** Lowest variant (1..n) not used yet; none left → the original (0). */
export function pickVariant(ex: Exercise, used: Set<number> | undefined): number {
  for (let i = 1; i <= ex.variants.length; i++) if (!used?.has(i)) return i;
  return 0;
}

const hasUnused = (ex: Exercise, used: UsedVariants) => pickVariant(ex, used.get(ex.id)) !== 0;

function shuffle<T>(xs: T[], rng: Rng): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function toItems(exs: Exercise[], used: UsedVariants, rng: Rng): DrawnItem[] {
  return orderByDifficulty(exs, rng).map((e) => ({ exerciseId: e.id, variantIndex: pickVariant(e, used.get(e.id)) }));
}

/**
 * Missed exercises of `graded` come back; padded to MIN_RETAKE_SIZE from the topic's other playable
 * exercises, those with an unused variant first (random within each group). Open exercises only
 * `withOpen` (a provider is connected).
 */
export function buildRetake(topic: Topic, graded: RetakeInput[], used: UsedVariants, rng: Rng, withOpen = false): DrawnItem[] {
  const auto = playable(topic, withOpen);
  const missedIds = new Set(graded.filter((g) => !g.passed).map((g) => g.exerciseId));
  const missed = auto.filter((e) => missedIds.has(e.id));
  const others = auto.filter((e) => !missedIds.has(e.id));
  const pool = [
    ...shuffle(others.filter((e) => hasUnused(e, used)), rng),
    ...shuffle(others.filter((e) => !hasUnused(e, used)), rng),
  ];
  const picked = [...missed, ...pool.slice(0, Math.max(0, MIN_RETAKE_SIZE - missed.length))];
  return toItems(picked, used, rng);
}

/** Every playable exercise, each as its lowest unused variant, else the original. */
export function drawReplay(topic: Topic, used: UsedVariants, rng: Rng, withOpen = false): DrawnItem[] {
  return toItems(playable(topic, withOpen), used, rng);
}
