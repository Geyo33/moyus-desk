// Saving an imported topic into the topics folder: fresh ids, a safe file name,
// the duplicate check and the facts the preview shows.
import type { ExerciseType, Topic } from './schema';

/** Fresh meta.id (and series.id, or `seriesId` when the parts of a series share one), format set, continues dropped. */
export function prepareForSave(t: Topic, newId: () => string = () => crypto.randomUUID(), seriesId?: string): Topic {
  const { continues: _, ...rest } = t;
  const out: Topic = { ...rest, format: 'moyus-desk/topic', meta: { ...t.meta, id: newId() } };
  if (t.series) out.series = { ...t.series, id: seriesId ?? newId() };
  return out;
}

/** The files of a whole series: one series id, each part's place from its slot, fresh topic ids, the session in use, unique names. */
export function planSeriesSave(
  parts: Topic[], session: Topic['session'], taken: string[], newId: () => string = () => crypto.randomUUID(),
): { name: string; text: string }[] {
  const seriesId = newId();
  const names = [...taken];
  return parts.map((p, i) => {
    const t = prepareForSave({ ...p, session, series: { part: i + 1, of: parts.length } }, newId, seriesId);
    const name = fileNameFor(t.meta.title, names);
    names.push(name);
    return { name, text: JSON.stringify(t, null, 2) + '\n' };
  });
}

/** Windows device names; they count before the first dot too ("AUX.txt" is the device). */
const RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i;
const MAX_BASE = 60;
const trimEnds = (s: string) => s.replace(/^[\s.-]+|[\s.-]+$/g, '');

/** Safe Windows file name from the title, unique among `taken` (case-insensitive), ending in `.ext`. */
export function fileNameFor(title: string, taken: string[], ext: 'json' | 'moyu' = 'json'): string {
  let base = title
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  // Cut by characters, not UTF-16 units, so an emoji is never split in half.
  base = trimEnds(Array.from(trimEnds(base)).slice(0, MAX_BASE).join('')) || 'topic';
  const dot = base.indexOf('.');
  const head = dot < 0 ? base : base.slice(0, dot);
  if (RESERVED.test(head.trim())) base = `${head}-topic${base.slice(head.length)}`;
  const used = new Set(taken.map((n) => n.toLowerCase()));
  let name = `${base}.${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} -${i}.${ext}`;
  return name;
}

/** JSON with object keys sorted, so key order never makes two topics differ. */
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(',')}}`
      : JSON.stringify(v);

/** The topic as canonical JSON with meta.id and series.id left out. */
export const withoutIds = (t: Topic): string => canonical({ ...t, meta: { ...t.meta, id: null }, series: t.series ? { ...t.series, id: null } : null });

/** Same content ignoring meta.id and series.id. */
export function sameTopic(a: Topic, b: Topic): boolean {
  return withoutIds(a) === withoutIds(b);
}

export type PreviewFacts = { counts: [ExerciseType, number][]; offline: boolean; sample: string | null };

/** Counts by type (most first), offline when no `open`, sample = prompt of the first non-open exercise. */
export function previewFacts(t: Topic): PreviewFacts {
  const counts = new Map<ExerciseType, number>();
  for (const e of t.exercises) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  const sample = t.exercises.find((e) => e.type !== 'open') ?? t.exercises[0];
  return {
    counts: [...counts].sort((a, b) => b[1] - a[1]),
    offline: !counts.has('open'),
    sample: sample?.prompt ?? null,
  };
}
