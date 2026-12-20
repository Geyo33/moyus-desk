// Library rows: built-in samples, files in the topics folder, and saved topics whose file is gone.
// Pure apart from hashing. Scanning never writes to the DB; a topic is saved when it's picked.
import type { StoredTopic, TopicStatus } from '../study/repo';
import { decodeTopic } from './encode';
import { parseTopicText } from './parse';
import type { Topic } from './schema';
import { formatIssue, type ValidateOptions, type Validation } from './validate';
import { readTopicText, shareObjectIn } from './share';
import { needsProvider, waitingText, type WaitingInfo } from '../study/status';
import { seriesTitle } from './series';

export type TopicFile = { name: string; text?: string | null; error?: string | null };
export type Candidate = { source: string; hash: string | null; validation: Validation; title: string };
export type LibraryRow = {
  source: string;
  kind: 'builtin' | 'file' | 'removed';
  title: string;
  status: TopicStatus;
  active: boolean;
  autoCount: number;
  openCount: number;
  offline: boolean;
  errors: string[];
  moreErrors: number;
  warnings: string[];
  note: string | null;
  canStudy: boolean;
  /** "Replay" for a completed topic. */
  studyLabel: 'Study this' | 'Replay';
  /** Revealed exams: none, all seen, or one not opened yet. */
  results: 'none' | 'seen' | 'new';
  reason: string | null;
  /** The active topic, outside an exam. */
  canUnload: boolean;
  /** A stored topic with a round in progress, outside an exam. */
  canReset: boolean;
  /** A stored topic whose file is gone can be removed from the library, outside an exam. */
  canRemove: boolean;
  /** Open exercises left out because no provider is connected (0 = no banner). */
  openLeftOut: number;
  /** The topic's exam waits for its grades: the problem in plain words; null = not waiting. */
  waiting: string | null;
  /** Retry now can be offered (no request on its way). */
  canRetry: boolean;
  /** Only the user can fix it: offer the Provider view. */
  waitingNeedsProvider: boolean;
  /** The part number, for a row inside a series group. */
  part: number | null;
  /** "🔒 Pass part K first" when the part is locked (canStudy is then false). */
  locked: string | null;
  /** A folder file that validates now: Share… can export it. */
  canShare: boolean;
};
export type TrackChip = { part: number; state: 'done' | 'current' | 'open' | 'locked' | 'missing' };
/** A series: its parts in order, missing ones included, and a track. */
export type SeriesGroup = {
  kind: 'series';
  id: string;
  title: string;
  of: number;
  active: boolean;
  /** Every part 1..of has a valid folder file: Share… can export the whole series. */
  canShare: boolean;
  track: TrackChip[];
  parts: ({ kind: 'part'; row: LibraryRow } | { kind: 'missing'; part: number })[];
};
export type LibraryEntry = { kind: 'topic'; row: LibraryRow } | SeriesGroup;
export type ExamSummary = Map<string /* topic id */, { any: boolean; unseen: boolean }>;

const MAX_ERRORS = 5;
export const NOTE_CHANGED = 'File changed; used from the next cycle';
export const NOTE_REMOVED = 'File removed';
export const NOTE_BROKEN = 'File has errors; the saved copy is used';
export const REASON_OPEN_ONLY = 'Only open exercises; connect a provider to study it';
export const REASON_EXAM = 'Exam in progress';
export const NOTE_CHANGED_RETAKE = 'File changed; used once the topic is passed';

import { sha256Hex } from './hash';

/** Title shown even for a file that doesn't validate: meta.title if it can be read, else the file name. */
function readableTitle(text: string, fallback: string, v: Validation): string {
  if (v.topic) return v.topic.meta.title;
  if (shareObjectIn(text)) return fallback;
  const r = parseTopicText(text);
  const title = r.ok ? (r.value as { meta?: { title?: unknown } } | null)?.meta?.title : undefined;
  return typeof title === 'string' && title.trim() ? title : fallback;
}

export async function toCandidate(source: string, f: { text?: string | null; error?: string | null }, opts: ValidateOptions = {}): Promise<Candidate> {
  if (f.text == null) {
    return { source, hash: null, title: source, validation: { topic: null, errors: [{ message: f.error ?? 'File could not be read' }], warnings: [] } };
  }
  const validation = await readTopicText(f.text, opts);
  return { source, hash: await sha256Hex(f.text), title: readableTitle(f.text, source, validation), validation };
}

const counts = (t: Topic | null) => {
  const open = t ? t.exercises.filter((e) => e.type === 'open').length : 0;
  const auto = t ? t.exercises.length - open : 0;
  return { autoCount: auto, openCount: open, offline: !!t && open === 0 };
};

type Ctx = {
  activeTopicId: string | null; exams: ExamSummary; examRunning: boolean; openCycles: Set<string>; hasProvider: boolean;
  waiting: Map<string, WaitingInfo>; nowMs: number;
};

function row(kind: LibraryRow['kind'], c: Candidate | null, s: StoredTopic | null, ctx: Ctx): LibraryRow {
  const { activeTopicId } = ctx;
  const v = c?.validation ?? null;
  const snapshot = s ? decodeTopic(s.json) : null;
  const topic = snapshot ?? v?.topic ?? null;
  const errors = (v?.errors ?? []).map(formatIssue);
  const active = !!s && s.id === activeTopicId;
  const { autoCount, openCount, offline } = counts(topic);

  let note: string | null = null;
  if (kind === 'removed') note = NOTE_REMOVED;
  else if (s && v && !v.topic) note = NOTE_BROKEN;
  else if (s && c && c.hash !== s.fileHash) note = s.status === 'retake' ? NOTE_CHANGED_RETAKE : NOTE_CHANGED;

  const playable = !!topic && (autoCount > 0 || (openCount > 0 && ctx.hasProvider));
  const completed = s?.status === 'completed';
  let reason = topic && !playable ? REASON_OPEN_ONLY : null;
  if (playable && ctx.examRunning) reason = REASON_EXAM;
  const ex = s ? ctx.exams.get(s.id) : undefined;
  return {
    source: c?.source ?? s!.source,
    kind,
    title: s?.title ?? c?.title ?? '',
    status: s?.status ?? 'new',
    active,
    autoCount,
    openCount,
    offline,
    errors: errors.slice(0, MAX_ERRORS),
    moreErrors: Math.max(0, errors.length - MAX_ERRORS),
    warnings: (v?.warnings ?? []).map(formatIssue),
    note,
    // An active topic with no round (a reset whose draw failed) can be started again.
    canStudy: playable && (!active || completed || !ctx.openCycles.has(s!.id)) && !ctx.examRunning,
    studyLabel: completed ? 'Replay' : 'Study this',
    results: !ex?.any ? 'none' : ex.unseen ? 'new' : 'seen',
    reason,
    canUnload: active && !ctx.examRunning,
    canReset: !!s && ctx.openCycles.has(s.id) && !ctx.examRunning,
    canRemove: kind === 'removed' && !ctx.examRunning,
    openLeftOut: ctx.hasProvider ? 0 : openCount,
    ...waitingFields(s ? ctx.waiting.get(s.id) : undefined, ctx.nowMs),
    part: null,
    locked: null,
    canShare: kind === 'file' && !!v?.topic,
  };
}

function waitingFields(w: WaitingInfo | undefined, nowMs: number) {
  return {
    waiting: w ? waitingText(w, nowMs) : null,
    canRetry: !!w && !w.inFlight,
    waitingNeedsProvider: !!w && needsProvider(w),
  };
}

export function buildLibrary(i: {
  builtins: Candidate[];
  files: Candidate[];
  stored: StoredTopic[];
  activeTopicId: string | null;
  exams?: ExamSummary;
  examRunning?: boolean;
  /** Ids of stored topics with an open cycle. */
  openCycles?: Set<string>;
  /** A provider is connected: open exercises can be studied. */
  hasProvider?: boolean;
  /** Topic id → its waiting exam. */
  waiting?: Map<string, WaitingInfo>;
  nowMs?: number;
  /** Ids of stored topics with a passed, revealed exam (series unlock). */
  passed?: Set<string>;
}): LibraryEntry[] {
  const ctx: Ctx = {
    activeTopicId: i.activeTopicId, exams: i.exams ?? new Map(), examRunning: i.examRunning ?? false, openCycles: i.openCycles ?? new Set(),
    hasProvider: i.hasProvider ?? false,
    waiting: i.waiting ?? new Map(), nowMs: i.nowMs ?? Date.now(),
  };
  const bySource = new Map(i.stored.map((s) => [s.source, s]));
  const files = [...i.files].sort((a, b) => a.source.toLowerCase().localeCompare(b.source.toLowerCase()));
  const seen = new Set([...i.builtins, ...files].map((c) => c.source));
  const items: Item[] = [
    ...i.builtins.map((c) => item('builtin', c, bySource.get(c.source) ?? null, ctx)),
    ...files.map((c) => item('file', c, bySource.get(c.source) ?? null, ctx)),
    ...i.stored.filter((s) => !seen.has(s.source)).map((s) => item('removed', null, s, ctx)),
  ];
  return group(items, i.passed ?? new Set(), ctx.hasProvider);
}

type Item = { row: LibraryRow; storedId: string | null; series: { id: string; part: number; of: number } | null };

function item(kind: LibraryRow['kind'], c: Candidate | null, s: StoredTopic | null, ctx: Ctx): Item {
  // The file's topic when it validates, else the saved snapshot (as the study path picks it).
  // Built-ins always validate; the solar samples form a built-in series.
  const t = c?.validation.topic ?? (kind !== 'builtin' && s ? decodeTopic(s.json) : null);
  const sr = t?.series;
  const series = sr?.id ? { id: sr.id, part: sr.part, of: sr.of } : null;
  return { row: row(kind, c, s, ctx), storedId: s?.id ?? null, series };
}

/** Series parts gathered into groups, placed where their first part would be; locks worked out. */
function group(items: Item[], passed: Set<string>, hasProvider: boolean): LibraryEntry[] {
  const out: LibraryEntry[] = [];
  const bySeries = new Map<string, Item[]>();
  for (const it of items) {
    if (!it.series) {
      out.push({ kind: 'topic', row: it.row });
      continue;
    }
    const list = bySeries.get(it.series.id);
    if (list) list.push(it);
    else {
      bySeries.set(it.series.id, [it]);
      out.push({ kind: 'series', id: it.series.id } as SeriesGroup); // filled in below
    }
  }
  return out.map((e) => (e.kind === 'series' ? seriesGroup(e.id, bySeries.get(e.id)!, passed, hasProvider) : e));
}

const unstudyable = (r: LibraryRow, hasProvider: boolean) => r.autoCount === 0 && (r.openCount === 0 || !hasProvider);

function seriesGroup(id: string, members: Item[], passed: Set<string>, hasProvider: boolean): SeriesGroup {
  const of = Math.max(...members.map((m) => Math.max(m.series!.of, m.series!.part)));
  const byPart = new Map<number, Item[]>();
  for (const m of members) byPart.set(m.series!.part, [...(byPart.get(m.series!.part) ?? []), m]);
  const isOpen = (part: number, m: Item): boolean => {
    if (part === 1 || m.storedId) return true;
    const prev = byPart.get(part - 1) ?? [];
    if (prev.length === 0 || prev.every((p) => unstudyable(p.row, hasProvider))) return true;
    return prev.some((p) => p.storedId !== null && passed.has(p.storedId));
  };
  const parts: SeriesGroup['parts'] = [];
  const track: TrackChip[] = [];
  for (let part = 1; part <= of; part++) {
    const ms = [...(byPart.get(part) ?? [])].sort((a, b) => a.row.source.toLowerCase().localeCompare(b.row.source.toLowerCase()));
    if (ms.length === 0) {
      parts.push({ kind: 'missing', part });
      track.push({ part, state: 'missing' });
      continue;
    }
    const rows = ms.map((m) => {
      const open = isOpen(part, m);
      return { ...m.row, part, locked: open ? null : `🔒 Pass part ${part - 1} first`, canStudy: open && m.row.canStudy };
    });
    for (const r of rows) parts.push({ kind: 'part', row: r });
    const state: TrackChip['state'] = rows.some((r) => r.active || r.status === 'in_progress' || r.status === 'retake') ? 'current'
      : rows.some((r) => r.status === 'completed') ? 'done'
      : rows.every((r) => r.locked) ? 'locked' : 'open';
    track.push({ part, state });
  }
  const titles = parts.flatMap((p) => (p.kind === 'part' ? [p.row.title] : []));
  return {
    kind: 'series', id, title: seriesTitle([...new Set(titles)]), of,
    active: parts.some((p) => p.kind === 'part' && p.row.active), track, parts,
    canShare: Array.from({ length: of }, (_, k) => k + 1).every((n) => parts.some((p) => p.kind === 'part' && p.row.part === n && p.row.canShare)),
  };
}

/** Why a locked series part can't be studied ("Pass part K of “Series” first."), or null. */
export function studyRefusal(entries: LibraryEntry[], source: string): string | null {
  for (const e of entries) {
    if (e.kind !== 'series') continue;
    for (const p of e.parts) {
      if (p.kind === 'part' && p.row.source === source && p.row.locked) return `Pass part ${p.row.part! - 1} of “${e.title}” first.`;
    }
  }
  return null;
}
