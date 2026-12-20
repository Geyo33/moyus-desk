// Which animation tag the companion plays (game-design-spec § Companion).
// Pure: the page feeds it state changes, tag ends, face clicks and the time, and plays whatever
// tag it returns (null = keep playing).
import { BOOP_LOOK_MS, CLASSIC_MOMENTS, type ClassicMoment, GOOFY_MAX_MS, GOOFY_MIN_MS, GOOFY_MS, LOOK_UP_MS, MOMENT_ITEM_CHANCE, MOMENT_MAX_MS, MOMENT_MIN_MS } from '../config';
import type { CompanionStateName } from '../study/companionState';

const BASE: Record<CompanionStateName, string> = {
  idle: 'idle',
  studying: 'studying',
  asking: 'raise_hand_hold',
  noted: 'noted',
  exam: 'exam',
  passed: 'passed_in',
  failed: 'failed',
  dozing: 'doze_in',
  drowsy: 'drowsy',
  waiting: 'waiting',
};

/** The tag a state starts with (asking is entered through raise_hand_in, see AnimDirector). */
export function baseTag(s: CompanionStateName): string {
  return BASE[s];
}

/** The goofy twin suffix: `idle_goofy` is `idle` with the curled mouth, same frames and timings. */
const GOOFY = '_goofy';
/** One tag is the other's goofy twin (swapped keeping the frame). */
export function isTwin(a: string, b: string): boolean {
  return a === b + GOOFY || b === a + GOOFY;
}

/** What a click on the face does: boop, wake it, or (short meaningful moments) open the menu. */
export function faceAction(s: CompanionStateName): 'boop' | 'wake' | 'menu' {
  if (s === 'studying' || s === 'drowsy' || s === 'idle' || s === 'exam' || s === 'waiting') return 'boop';
  return s === 'dozing' ? 'wake' : 'menu';
}

/**
 * A studying moment: `shot` = a classic one-shot tag (page turn, head scratch, pencil twirl), `item` =
 * the worn desk action item's tag; both end on their own tag's end. The look-up is timed.
 */
type Moment = { kind: 'shot'; tag: string } | { kind: 'look'; endsAt: number } | { kind: 'item'; tag: string };
/** The one-shot tag of each classic moment (the look-up plays `idle` for LOOK_UP_MS instead). */
const CLASSIC_TAGS: Record<Exclude<ClassicMoment, 'look'>, string> = { page: 'study_page', scratch: 'study_scratch', twirl: 'study_twirl' };
/**
 * Every sheet tag the director can return (item moments come from items.json, checked by the build).
 * The sprite tests check each is in the built sheet: a missing one would throw in the ticker.
 */
export const DIRECTOR_TAGS: string[] = [
  ...new Set([
    ...Object.values(BASE),
    'raise_hand_in', 'raise_hand_out', 'wake', 'boop',
    ...Object.values(CLASSIC_TAGS),
    baseTag('idle') + GOOFY, baseTag('studying') + GOOFY,
  ]),
];
/** Face-click reaction: the boop, then the idle look until endsAt. */
type Reaction = { phase: 'boop' } | { phase: 'look'; endsAt: number };
/**
 * Goofy mouth in the plain idle / studying loop: waiting until `at`, or showing until `until`.
 * A moment, reaction or preview pauses the wait (`pausedAt`) and ends a spell that is showing.
 */
type Goofy = { phase: 'wait'; at: number; pausedAt?: number } | { phase: 'on'; until: number };

export class AnimDirector {
  private state: CompanionStateName | null = null;
  /** A transition that must finish before the next state's tag (hand coming down, waking up). */
  private transit: 'raise_hand_out' | 'wake' | null = null;
  /** The wake-up came from a face click: the idle look follows it. */
  private lookAfterWake = false;
  /** A dev preview is playing; moments wait, its end returns to the state's tag. */
  private previewing = false;
  /** When a looping preview gives way (null: a one-shot, it ends through onEnd). */
  private previewEndsAt: number | null = null;
  private moment: Moment | null = null;
  private reaction: Reaction | null = null;
  private nextMomentAt: number | null = null;
  /** The worn desk action item's moment tag, or null. */
  private deskMoment: string | null = null;
  /** Null = not in the plain loop, or no wait started yet: tick() starts one when it is. */
  private goofy: Goofy | null = null;

  constructor(private rng: () => number = Math.random) {}

  setState(s: CompanionStateName, nowMs: number): string | null {
    if (s === this.state) return null;
    this.goofy = null;
    // A face click while drowsy is input, so studying follows within a tick: let the boop and its
    // look finish (the look's end plays studying and starts the moment wait).
    if (this.state === 'drowsy' && s === 'studying' && this.reaction) {
      this.state = s;
      return null;
    }
    // Between studying and drowsy a running moment (any kind) finishes first; its end
    // plays the state that's current by then.
    const calm = (x: CompanionStateName | null) => x === 'studying' || x === 'drowsy';
    if (this.moment && calm(this.state) && calm(s)) {
      this.state = s;
      this.nextMomentAt = null;
      return null;
    }
    const prev = this.state;
    const wasPreviewing = this.previewing;
    this.state = s;
    this.previewing = false;
    this.previewEndsAt = null;
    this.moment = null;
    this.reaction = null;
    this.nextMomentAt = null;
    if (s === 'studying') this.schedule(nowMs);
    // after a preview the companion isn't in its old pose, so there's nothing to come out of
    if (prev === 'dozing' && !wasPreviewing) {
      this.transit = 'wake';
      return 'wake';
    }
    if (this.transit !== 'wake') this.lookAfterWake = false; // only a wake still playing keeps it
    if (s === 'asking') {
      if (this.transit === 'wake') return null; // waking first, then the hand
      this.transit = null;
      return 'raise_hand_in';
    }
    if (prev === 'asking' && !wasPreviewing) {
      this.transit = 'raise_hand_out';
      return 'raise_hand_out';
    }
    return this.transit ? null : baseTag(s);
  }

  /** A one-shot tag (no loop, no next) has finished. */
  onEnd(tag: string, nowMs: number): string | null {
    if (!this.state) return null;
    if (this.transit && tag === this.transit) {
      this.transit = null;
      const look = this.lookAfterWake;
      this.lookAfterWake = false;
      if (this.state === 'asking') return 'raise_hand_in';
      if (look && (this.state === 'studying' || this.state === 'idle')) return this.startLook(nowMs);
      return baseTag(this.state);
    }
    if (this.previewing) {
      this.previewing = false;
      this.previewEndsAt = null;
      if (this.state === 'studying') this.schedule(nowMs);
      return baseTag(this.state);
    }
    if (tag === 'boop' && this.reaction?.phase === 'boop') {
      if (this.state === 'exam') {
        this.reaction = null;
        return 'exam';
      }
      return this.startLook(nowMs);
    }
    if ((this.moment?.kind === 'shot' || this.moment?.kind === 'item') && tag === this.moment.tag) return this.endMoment(nowMs);
    return null;
  }

  /** Call every frame: ends previews and the idle look, starts and ends studying moments. */
  tick(nowMs: number): string | null {
    if (!this.state) return null;
    if (this.previewing || this.reaction || this.moment || this.transit) this.pauseGoofy(nowMs); // not the plain loop
    if (this.previewing) {
      if (this.previewEndsAt === null || nowMs < this.previewEndsAt) return null;
      this.previewing = false;
      this.previewEndsAt = null;
      if (this.state === 'studying') this.schedule(nowMs);
      return baseTag(this.state);
    }
    if (this.reaction) {
      if (this.reaction.phase !== 'look' || nowMs < this.reaction.endsAt) return null;
      this.reaction = null;
      if (this.state === 'studying') this.schedule(nowMs);
      return baseTag(this.state);
    }
    if (this.moment) return this.moment.kind === 'look' && nowMs >= this.moment.endsAt ? this.endMoment(nowMs) : null;
    if ((this.state !== 'studying' && this.state !== 'idle') || this.transit) return null;
    if (this.state !== 'studying' || this.nextMomentAt === null || nowMs < this.nextMomentAt) return this.goofyTick(nowMs);
    this.nextMomentAt = null;
    this.pauseGoofy(nowMs); // a moment due wins over the goofy mouth
    // Two pools: the desk item (only if one is worn), else an even pick from the classic list.
    if (this.deskMoment && this.rng() < MOMENT_ITEM_CHANCE) {
      this.moment = { kind: 'item', tag: this.deskMoment };
      return this.deskMoment;
    }
    const kind = CLASSIC_MOMENTS[Math.min(CLASSIC_MOMENTS.length - 1, Math.floor(this.rng() * CLASSIC_MOMENTS.length))];
    if (kind !== 'look') {
      this.moment = { kind: 'shot', tag: CLASSIC_TAGS[kind] };
      return CLASSIC_TAGS[kind];
    }
    this.moment = { kind: 'look', endsAt: nowMs + LOOK_UP_MS };
    return 'idle';
  }

  /**
   * The worn desk action item's moment (null: none). An item moment of another item (swapped or taken
   * off) ends at once, since its frames draw that item: returns the tag to play then, else null.
   */
  setDeskMoment(tag: string | null, nowMs: number): string | null {
    this.deskMoment = tag;
    if (this.moment?.kind === 'item' && this.moment.tag !== tag) return this.endMoment(nowMs);
    return null;
  }

  /** Whether a click on the desk item belongs to it (a moment worn, a boop state); otherwise it opens the menu. */
  itemClickable(): boolean {
    return !!this.state && !!this.deskMoment && faceAction(this.state) === 'boop';
  }

  /**
   * A click on the desk action item (or its try-on): its moment, in the states where a face click
   * boops. Null when no item, a state whose click opens the menu or wakes, or it's already playing.
   */
  itemClick(): string | null {
    if (!this.itemClickable() || !this.deskMoment) return null;
    if (this.moment?.kind === 'item' && this.moment.tag === this.deskMoment) return null;
    this.moment = { kind: 'item', tag: this.deskMoment };
    this.reaction = null;
    this.transit = null;
    this.lookAfterWake = false;
    this.previewing = false;
    this.previewEndsAt = null;
    this.nextMomentAt = null;
    return this.deskMoment;
  }

  /**
   * A click on the face. Returns 'boop' (restarting one already running), or null: while dozing it
   * only notes that the idle look follows the wake-up (the controller's wake changes the state),
   * and in states whose click opens the menu it does nothing.
   */
  faceClick(): string | null {
    if (!this.state) return null;
    const action = faceAction(this.state);
    if (action === 'wake') {
      this.lookAfterWake = true;
      return null;
    }
    if (action !== 'boop') return null;
    this.reaction = { phase: 'boop' };
    this.transit = null;
    this.lookAfterWake = false;
    this.previewing = false;
    this.previewEndsAt = null;
    this.moment = null;
    this.nextMomentAt = null;
    return 'boop';
  }

  /**
   * Dev: play any tag now. It gives way on its end (one-shots), after `lengthMs` (loops; see
   * previewLength), or on the next state change.
   */
  preview(tag: string, nowMs: number, lengthMs: number | null = null): string {
    this.previewing = true;
    this.previewEndsAt = lengthMs === null ? null : nowMs + lengthMs;
    this.transit = null;
    this.lookAfterWake = false;
    this.moment = null;
    this.reaction = null;
    return tag;
  }

  /**
   * After an animation error: forget transitions, moments and reactions (their ends may never come)
   * and start the current state afresh. Returns its first tag, or null before any state.
   */
  resync(nowMs: number): string | null {
    const s = this.state;
    if (!s) return null;
    this.state = null;
    this.transit = null;
    this.lookAfterWake = false;
    return this.setState(s, nowMs);
  }

  /** Dev: start a moment on the next tick (studying only). */
  momentNow(nowMs: number) {
    if (this.state === 'studying' && !this.moment && !this.reaction) this.nextMomentAt = nowMs;
  }

  /** Out of the plain loop: a showing spell ends; a wait stops counting until the loop is back. */
  private pauseGoofy(nowMs: number) {
    if (this.goofy?.phase === 'on') this.goofy = null;
    else if (this.goofy && this.goofy.pausedAt === undefined) this.goofy = { ...this.goofy, pausedAt: nowMs };
  }

  /** The plain idle / studying loop: start a wait, swap to the goofy twin when it's due, back after GOOFY_MS. */
  private goofyTick(nowMs: number): string | null {
    const base = baseTag(this.state!);
    if (!this.goofy) {
      this.goofy = { phase: 'wait', at: nowMs + GOOFY_MIN_MS + this.rng() * (GOOFY_MAX_MS - GOOFY_MIN_MS) };
      return null;
    }
    if (this.goofy.phase === 'wait') {
      if (this.goofy.pausedAt !== undefined) this.goofy = { phase: 'wait', at: this.goofy.at + nowMs - this.goofy.pausedAt };
      if (nowMs < this.goofy.at) return null;
      this.goofy = { phase: 'on', until: nowMs + GOOFY_MS };
      return base + GOOFY;
    }
    if (nowMs < this.goofy.until) return null;
    this.goofy = null;
    return base;
  }

  /** A moment is over: back to studying (and the next wait), or to drowsy if that came meanwhile. */
  private endMoment(nowMs: number): string {
    this.moment = null;
    if (this.state !== 'studying') return baseTag(this.state!);
    this.schedule(nowMs);
    return 'studying';
  }

  private startLook(nowMs: number): string {
    this.reaction = { phase: 'look', endsAt: nowMs + BOOP_LOOK_MS };
    this.moment = null;
    this.nextMomentAt = null;
    return 'idle';
  }

  private schedule(nowMs: number) {
    this.nextMomentAt = nowMs + MOMENT_MIN_MS + this.rng() * (MOMENT_MAX_MS - MOMENT_MIN_MS);
  }
}
