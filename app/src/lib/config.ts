// Numbers to tune in playtesting (docs/game-design-spec.md § Numbers to tune).
// Ones the user can change live in settings.ts with their defaults and ranges.

/** Input in the last 60 s counts as active. */
export const ACTIVE_WINDOW_MS = 60_000;
/** Input stopping this long after activity is the pause that triggers the bubble (spec: 3–5 s). */
export const PAUSE_TRIGGER_MS = 4_000;
export const QUEUE_SIZE = 3;
/** An unanswered bubble moves to the queue after this. */
export const BUBBLE_TIMEOUT_MS = 120_000;
/** The most one tick may add to study time or a bubble's timeout (sleep or a stalled tick add nothing more). */
export const TICK_CLAMP_MS = 2_000;
/** Trigger state is saved at least this often while it changes. */
export const TRIGGER_SAVE_MS = 30_000;
export const MIN_RETAKE_SIZE = 5;
export const POINTS_PER_EXERCISE = 5;
export const PERFECT_BONUS = 0.25;
export const DEFAULT_EXERCISES_PER_CYCLE = 20;
export const DEFAULT_PASS_SCORE = 0.7;
/** Exam phase length per exercise; the fast one with the Short exam setting on. */
export const EXAM_MS_PER_EXERCISE = 6_000;
export const EXAM_MS_PER_EXERCISE_FAST = 1_000;
/** Exam progress is saved at least this often while it moves (every tick: a quit loses at most 1 s). */
export const EXAM_SAVE_MS = 1_000;
/** How long the companion shows passed / failed after the reveal. */
export const RESULT_STATE_MS = 6_000;
/** How long the companion shows "noted" after an answer. */
export const NOTED_MS = 2_000;
/** While studying, a "moment" (a classic one or the desk item's) starts after a random wait in this range. */
export const MOMENT_MIN_MS = 15_000;
export const MOMENT_MAX_MS = 45_000;
/** A worn desk action item's moment is picked this often; otherwise one from CLASSIC_MOMENTS, evenly. */
export const MOMENT_ITEM_CHANCE = 1 / 3;
/** The classic studying moments, picked evenly (more can join later, e.g. eureka). */
export const CLASSIC_MOMENTS: readonly ClassicMoment[] = ['scratch', 'page', 'twirl', 'look'];
export type ClassicMoment = 'page' | 'look' | 'scratch' | 'twirl';
/** In the plain idle and studying loops, the goofy mouth shows for GOOFY_MS after a random wait in this range. */
export const GOOFY_MIN_MS = 20_000;
export const GOOFY_MAX_MS = 60_000;
export const GOOFY_MS = 3_000;
/** How long the look-up moment plays the idle animation (about two idle loops). */
export const LOOK_UP_MS = 3_000;
/** The companion nods off after this much user idle time (while studying or idle). */
export const DOZE_AFTER_MS = 300_000;
/** Asleep, it wakes by itself after this much of your activity (your input alone doesn't wake it). */
export const WAKE_AFTER_ACTIVE_MS = 60_000;
/** Toward that minute, a tick counts only when your last input was this recent (real use, not one nudge). */
export const WAKE_INPUT_MS = 5_000;
/** After a face boop (or a wake by click), the idle look plays this long. */
export const BOOP_LOOK_MS = 5_500;
/** The public repo: source code, and release notes at `/releases/tag/v<version>`. */
export const REPO_URL = 'https://github.com/Geyo33/moyus-desk';
/** Automatic update check: this long after the last good one. */
export const UPDATE_EVERY_MS = 7 * 24 * 3_600_000;
/** A failed automatic check is tried again after this (or at the next start). */
export const UPDATE_RETRY_MS = 24 * 3_600_000;
/** Whether a check is due is looked at this long after start, then every UPDATE_LOOK_MS (Moyu can run for weeks). */
export const UPDATE_FIRST_LOOK_MS = 30_000;
export const UPDATE_LOOK_MS = 3_600_000;
