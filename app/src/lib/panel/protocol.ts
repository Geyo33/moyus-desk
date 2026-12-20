// Events between the companion window (owns the state) and the panel window (renders it).
// Handshake: the panel loads and emits `panel-ready`; the companion answers with `panel-data`.
import type { Answer, ExercisePayload } from '../study/present';
import type { ResultsPayload } from '../study/results';
import type { LibraryEntry } from '../topics/library';
import type { Slot } from '../companion/items';
import type { WardrobePayload } from '../shop/wardrobe';

export type PanelView = 'exercise' | 'library' | 'settings' | 'results' | 'provider' | 'wardrobe' | 'import' | 'create' | 'welcome';

export type PanelData =
  | { view: 'exercise'; payload: ExercisePayload }
  /** draft: a series import waiting for parts ("Resume import (have of of)"). */
  | { view: 'library'; entries: LibraryEntry[]; draft: { have: number; of: number } | null; message?: string }
  | { view: 'results'; payload: ResultsPayload }
  | { view: 'wardrobe'; payload: WardrobePayload }
  | { view: 'welcome'; payload: WelcomePayload }
  | { view: 'empty'; message: string };

export type ExerciseAction =
  | { kind: 'submit'; answer: Answer }
  | { kind: 'later' }
  | { kind: 'skip' }
  | { kind: 'close' }
  /** Leave the exercise and open the Provider view (the banner's button). */
  | { kind: 'provider' };
export type LibraryAction =
  | { kind: 'study'; source: string }
  | { kind: 'results'; source: string }
  | { kind: 'rescan' }
  | { kind: 'open-folder' }
  /** Open the Import view. */
  | { kind: 'import' }
  /** Open the Create topic view. */
  | { kind: 'create' }
  | { kind: 'unload' }
  | { kind: 'reset'; source: string }
  /** Remove a topic whose file is gone, with its progress (points stay). */
  | { kind: 'remove'; source: string }
  /** Export a topic or a whole series as a .moyu file (handled in the panel window). */
  | { kind: 'share'; source: string }
  | { kind: 'share-series'; id: string }
  /** Retry now for the topic's waiting exam. */
  | { kind: 'retry'; source: string }
  /** Open the Provider view (banner and waiting row buttons). */
  | { kind: 'provider' };
/** A topic card on the first-launch Welcome view; a series card stands for its part 1. */
export type WelcomeCard = { source: string; title: string; note: string; series: boolean };
/** The Welcome view (first launch): step 1 topic, 2 AI grading, 3 preferences. message: a refused start. */
export type WelcomePayload = { step: 1 | 2 | 3; cards: WelcomeCard[]; selected: string | null; hasProvider: boolean; askIntervalMin: number; updates: { supported: boolean; weekly: boolean }; message?: string };
/** saved: a topic saved in the Import view opened from Welcome (source = file name, or part 1's). */
export type WelcomeAction =
  | { kind: 'select'; source: string }
  | { kind: 'next' }
  | { kind: 'back' }
  | { kind: 'create' }
  | { kind: 'import' }
  | { kind: 'provider' }
  | { kind: 'saved'; source: string; title: string }
  | { kind: 'start'; askIntervalMin: number; weeklyUpdates: boolean };
export type ResultsAction = { kind: 'show'; examId: number } | { kind: 'close' };

/** Wardrobe: `try` a card (again = put back), buy, wear, take a slot off. */
export type WardrobeAction =
  | { kind: 'try'; id: string }
  | { kind: 'putBack' }
  | { kind: 'buy'; id: string }
  | { kind: 'wear'; id: string }
  | { kind: 'takeOff'; slot: Slot };

/** What Settings says about the last check or install; `idle` says nothing. */
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'latest'
  | 'check-failed'
  | 'downloading'
  | 'installing'
  /** Refused: an exercise or a view with unsaved work is open, or an exam runs. */
  | 'busy'
  | 'download-failed'
  | 'bad-update'
  | 'install-failed';
/** supported: false in dev builds. ask: show the one-time question. found: a newer version, if one is known. */
export type UpdateStatus = { supported: boolean; version: string; weekly: boolean; ask: boolean; found: string | null; phase: UpdatePhase; pct: number };
/** hello: Settings opened and wants the status. */
export type UpdateAction = { kind: 'hello' } | { kind: 'weekly'; on: boolean } | { kind: 'check' } | { kind: 'install' };

export const EV = {
  ready: 'panel-ready',
  data: 'panel-data',
  exercise: 'exercise-action',
  library: 'library-action',
  results: 'results-action',
  wardrobe: 'wardrobe-action',
  welcome: 'welcome-action',
  updateStatus: 'update-status',
  updateAction: 'update-action',
  closed: 'panel-closed',
} as const;

/** The panel keeps only data meant for the view it shows (a late reply for the previous view is dropped). */
export function acceptsData(view: string, data: PanelData): boolean {
  return data.view === view || ((view === 'exercise' || view === 'results') && data.view === 'empty');
}
