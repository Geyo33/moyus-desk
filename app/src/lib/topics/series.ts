// Collecting the parts of a series on the Import screen. Parts come one per reply
// (or several in one paste); a part may itself span replies ("continues": true). Parts are kept
// raw, so a part with problems and its fix prompt survive a close; each is validated when shown.
import type { Block } from './extract';
import { buildFixPrompt, buildResendPrompt } from './fixPrompt';
import { merge } from './importer';
import type { Topic } from './schema';
import { validateTopic, type Issue } from './validate';

type Obj = Record<string, unknown>;

export type SeriesDraft = {
  kind: 'series';
  of: number;
  /** Part number → the part as pasted (after its `continues` replies were merged). */
  parts: Record<number, Obj>;
  /** A part still coming in over several replies. */
  partial: { part: number; topic: Obj; replies: number } | null;
};

export type PartState =
  | { part: number; status: 'ok'; title: string; topic: Topic; warnings: Issue[] }
  | { part: number; status: 'problems'; title: string; errors: Issue[]; fixPrompt: string }
  | { part: number; status: 'arriving'; title: string; replies: number; exercises: number }
  | { part: number; status: 'waiting' };

export type SeriesStep =
  | {
      kind: 'collecting';
      draft: SeriesDraft;
      /** One line per block that didn't fit. */
      notes: string[];
      /** A good part pasted again: replace it? */
      ask: { part: number; block: Obj } | null;
      /** A block couldn't be read: ask the model for it again. */
      resend: { part: number; prompt: string } | null;
    }
  | { kind: 'complete'; draft: SeriesDraft; parts: { topic: Topic; warnings: Issue[] }[] }
  /** A single topic pasted while a series is being collected. */
  | { kind: 'single'; draft: SeriesDraft; block: Obj };

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id?: unknown }).id : undefined);
const titleOf = (o: Obj): string => {
  const t = (o.meta as { title?: unknown } | undefined)?.title;
  return typeof t === 'string' ? t : '';
};
const posInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;

/** The block's place in a series: an integer part ≥ 1 and of > 1, else null. */
export function seriesOf(o: Obj): { part: number; of: number } | null {
  const s = o.series as { part?: unknown; of?: unknown } | undefined;
  if (!s || typeof s !== 'object' || !posInt(s.part) || !posInt(s.of) || s.of < 2) return null;
  return { part: s.part, of: s.of };
}

function check(o: Obj): { topic: Topic; warnings: Issue[] } | { errors: Issue[] } {
  const { continues: _, ...rest } = o;
  const v = validateTopic(rest);
  return v.topic ? { topic: v.topic, warnings: v.warnings } : { errors: v.errors };
}

export function partStates(d: SeriesDraft): PartState[] {
  const out: PartState[] = [];
  for (let part = 1; part <= d.of; part++) {
    const raw = d.parts[part];
    if (d.partial?.part === part) {
      const t = d.partial.topic;
      out.push({ part, status: 'arriving', title: titleOf(t), replies: d.partial.replies, exercises: list(t.exercises).length });
    } else if (!raw) {
      out.push({ part, status: 'waiting' });
    } else {
      const c = check(raw);
      out.push('topic' in c
        ? { part, status: 'ok', title: c.topic.meta.title, topic: c.topic, warnings: c.warnings }
        : { part, status: 'problems', title: titleOf(raw), errors: c.errors, fixPrompt: buildFixPrompt(c.errors, { cutOff: false, part: { part, of: d.of, title: titleOf(raw) } }) });
    }
  }
  return out;
}

const lowestMissing = (d: SeriesDraft) => {
  for (let p = 1; p <= d.of; p++) if (!d.parts[p] || d.partial?.part === p) return p;
  return d.of;
};

/** The part a block that couldn't be read was meant to be: the part written in it, else the arriving one, else the first missing. */
function brokenPart(d: SeriesDraft, raw: string): number {
  const m = /"series"\s*:\s*\{[^}]*?"part"\s*:\s*(\d+)/.exec(raw);
  const n = m ? Number(m[1]) : NaN;
  if (n >= 1 && n <= d.of) return n;
  return d.partial?.part ?? lowestMissing(d);
}

/** A `series` with a valid `of`: it names a series even when its part doesn't fit. */
const namesSeries = (o: Obj) => !!seriesOf({ series: { part: 1, of: (o.series as { of?: unknown } | undefined)?.of } });

/** Same rule as a long topic's draft: no title, or the same one in any case, continues it. */
const sameTitle = (a: Obj, b: Obj) => {
  const key = (o: Obj) => titleOf(o).trim().toLowerCase();
  return !key(a) || key(a) === key(b);
};

function done(draft: SeriesDraft, notes: string[], ask: { part: number; block: Obj } | null, resend: { part: number; prompt: string } | null): SeriesStep {
  if (!ask && !resend && !notes.length) {
    const st = partStates(draft);
    if (st.every((s) => s.status === 'ok')) {
      return { kind: 'complete', draft, parts: st.map((s) => (s.status === 'ok' ? { topic: s.topic, warnings: s.warnings } : null!)) };
    }
  }
  return { kind: 'collecting', draft, notes, ask, resend };
}

/** Puts a finished part into the draft (or the partial when it continues). */
function place(d: SeriesDraft, part: number, o: Obj, replies: number): SeriesDraft {
  const parts = { ...d.parts };
  if (o.continues === true) {
    delete parts[part];
    return { ...d, parts, partial: { part, topic: o, replies } };
  }
  return { ...d, parts: { ...parts, [part]: o }, partial: d.partial?.part === part ? null : d.partial };
}

const isGood = (o: Obj) => 'topic' in check(o);

/** Adds each block of a paste to the series being collected (or starts one). */
export function addBlocks(blocks: Block[], draft: SeriesDraft | null): SeriesStep {
  let d = draft;
  const notes: string[] = [];
  let ask: { part: number; block: Obj } | null = null;
  let resend: { part: number; prompt: string } | null = null;
  for (const [i, b] of blocks.entries()) {
    const label = blocks.length > 1 ? `Block ${i + 1}: ` : '';
    if (!b.ok) {
      if (d) resend ??= { part: brokenPart(d, b.raw), prompt: buildResendPrompt() };
      else notes.push(`${label}The answer was cut off or couldn't be read.`);
      continue;
    }
    const o = b.value;
    const s = seriesOf(o);
    // The next reply of a part arriving over several replies (it may or may not repeat `series`;
    // without it, the title must match). Repeated exercise ids: the model started the part over.
    if (d?.partial && (s ? s.part === d.partial.part : !namesSeries(o) && sameTitle(o, d.partial.topic))) {
      const p = d.partial;
      const have = new Set(list(p.topic.exercises).map(idOf));
      const restart = list(o.exercises).some((e) => have.has(idOf(e)));
      d = restart ? place(d, p.part, { ...o, series: o.series ?? p.topic.series }, 1) : place(d, p.part, merge(p.topic, o), p.replies + 1);
      continue;
    }
    // A series block whose part is 0, negative or not whole still names a series: not a single topic.
    const raw = o.series as { part?: unknown; of?: unknown } | undefined;
    const ofOk = seriesOf({ series: { part: 1, of: raw?.of } });
    if (!s && ofOk && typeof raw?.part === 'number') {
      notes.push(`${label}Part ${raw.part} doesn't fit a series of ${d?.of ?? ofOk.of} parts.`);
      continue;
    }
    if (!s) {
      // Alone in its paste, mid-series: ask. Among other blocks: a note, so the parts still land.
      if (d && blocks.length === 1) return { kind: 'single', draft: d, block: o };
      notes.push(`${label}This is a single topic, not a part of this series.`);
      continue;
    }
    if (d && s.of !== d.of) {
      notes.push(`${label}This part says “of ${s.of}”, the series has ${d.of} parts.`);
      continue;
    }
    if (s.part > (d?.of ?? s.of)) {
      notes.push(`${label}Part ${s.part} doesn't fit a series of ${d?.of ?? s.of} parts.`);
      continue;
    }
    d ??= { kind: 'series', of: s.of, parts: {}, partial: null };
    const old = d.parts[s.part];
    if (old && isGood(old) && o.continues !== true) {
      if (ask) notes.push(`${label}You already have part ${s.part}.`);
      else ask = { part: s.part, block: o };
      continue;
    }
    d = place(d, s.part, o, 1);
  }
  // Nothing fitted and there was no series yet: an empty one that only carries the notes (never saved as a part).
  d ??= { kind: 'series', of: 2, parts: {}, partial: null };
  return done(d, notes, ask, resend);
}

/** Where a stored draft stands: the preview when every part is good, else the card. */
export function seriesStepFor(draft: SeriesDraft): SeriesStep {
  return done(draft, [], null, null);
}

/** "Replace part K": the asked block takes the part's place. */
export function replacePart(draft: SeriesDraft, part: number, block: Obj): SeriesStep {
  return done(place(draft, part, block, 1), [], null, null);
}

/** The shared start of the part titles ("Solar system 1: …" + "Solar system 2: …" → "Solar system"), else the first title. */
export function seriesTitle(titles: string[]): string {
  const first = titles[0] ?? '';
  if (titles.length < 2) return first;
  let n = 0;
  while (n < first.length && titles.every((t) => t[n] === first[n])) n++;
  const shared = first.slice(0, n).replace(/[\s\d:\-–—·,.(]+$/u, '');
  return shared.length >= 3 ? shared : first;
}
