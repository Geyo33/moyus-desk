// When the companion dozes. Pure; fed by the 1 s activity ticks.
// It nods off after DOZE_AFTER_MS of your idle time and stays asleep through your input until
// woken: mustWake (a question, results, exam, panel), wake() (face click, menu), or a minute of activity.
import { DOZE_AFTER_MS, TICK_CLAMP_MS, WAKE_AFTER_ACTIVE_MS, WAKE_INPUT_MS } from '../config';

export type DozeTick = { nowMs: number; idleMs: number; canSleep: boolean; mustWake: boolean };

export class DozeTracker {
  dozing = false;
  /** Idle time at the last wake: a fresh DOZE_AFTER_MS is counted from it until you give input. */
  private idleBase = 0;
  private activeMs = 0;
  private lastAt: number | null = null;
  private lastIdle = 0;

  /** Returns true when dozing changed. */
  tick(t: DozeTick): boolean {
    const gap = this.lastAt === null ? 0 : Math.min(Math.max(t.nowMs - this.lastAt, 0), TICK_CLAMP_MS);
    this.lastAt = t.nowMs;
    this.lastIdle = t.idleMs;
    if (t.idleMs < this.idleBase) this.idleBase = 0; // you gave input since the wake
    if (this.dozing) {
      if (t.mustWake) return this.wake();
      if (t.idleMs < WAKE_INPUT_MS) this.activeMs += gap;
      return this.activeMs >= WAKE_AFTER_ACTIVE_MS ? this.wake() : false;
    }
    if (t.canSleep && t.idleMs - this.idleBase >= DOZE_AFTER_MS) {
      this.dozing = true;
      this.activeMs = 0;
      return true;
    }
    return false;
  }

  /** Wakes it now (face click, menu, panel). Returns true when it was dozing. */
  wake(): boolean {
    if (!this.dozing) return false;
    this.dozing = false;
    this.idleBase = this.lastIdle;
    return true;
  }
}
