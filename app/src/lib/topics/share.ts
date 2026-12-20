// Shared topic files: `moyus-desk/share` v1, extension .moyu. A plain header a
// future catalog can read without decoding, and the topic(s) base64-encoded in `data`:
// encoded, not encrypted, so opening the file doesn't spoil the answers by accident.
// Importing trusts `data` only: the hash is checked, then every topic is validated.
import { decodeJson, encodeJson } from './encode';
import { sha256Hex } from './hash';
import type { TopicFile } from './library';
import { fileNameFor, previewFacts, sameTopic, withoutIds } from './saveTopic';
import type { Topic } from './schema';
import { formatIssue, validateTopic, validateTopicText, type ValidateOptions, type Validation } from './validate';

export const SHARE_FORMAT = 'moyus-desk/share';
export const SHARE_EXT = 'moyu';
export const DAMAGED = 'This file is damaged.';
export const TOO_NEW = "Made by a newer Moyu's Desk; update to open it";
/** A series .moyu dropped into the topics folder: only the Import screen adds its parts. */
export const SEVERAL = 'A whole series: add it with Import ▸ Open file…';
export const PART_ALONE = 'This is one part of a series. Share the whole series from its card in the library.';

/** 'series': a whole series in one file (an export); 'topic': one topic, or one part kept in the folder. */
export type ShareKind = 'topic' | 'series';
type Counts = Record<string, number>;

export type ShareFile = {
  format: typeof SHARE_FORMAT;
  version: 1;
  kind: ShareKind;
  shareId: string;
  hash: string;
  title: string;
  description?: string;
  level?: string;
  uiLanguage: string;
  targetLanguage: string | null;
  sources?: string[];
  offline: boolean;
  counts: Counts;
  parts?: { part: number; title: string; counts: Counts }[];
  data: string;
};

export function isShareObject(v: unknown): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v) && (v as { format?: unknown }).format === SHARE_FORMAT;
}

/** The series id for a series, else meta.id; a topic with neither gets one made from its content. */
export async function shareIdOf(topics: Topic[]): Promise<string> {
  const first = topics[0];
  const id = topics.length > 1 || (first.series && first.series.of > 1) ? first.series?.id : first.meta.id;
  if (id) return id;
  return `c-${(await sha256Hex(topics.map(withoutIds).join('\n'))).slice(0, 32)}`;
}

const countsOf = (ts: Topic[]): Counts => {
  const out: Counts = {};
  for (const t of ts) for (const [type, n] of previewFacts(t).counts) out[type] = (out[type] ?? 0) + n;
  return out;
};

export async function makeShare(topics: Topic[], kind: ShareKind): Promise<ShareFile> {
  const data = encodeJson(topics);
  const m = topics[0].meta;
  const sources = [...new Set(topics.flatMap((t) => t.meta.sources ?? []))];
  return {
    format: SHARE_FORMAT,
    version: 1,
    kind,
    shareId: await shareIdOf(topics),
    hash: await sha256Hex(data),
    title: m.title,
    ...(m.description ? { description: m.description } : {}),
    ...(m.level ? { level: m.level } : {}),
    uiLanguage: m.uiLanguage,
    targetLanguage: m.targetLanguage,
    ...(sources.length ? { sources } : {}),
    offline: topics.every((t) => previewFacts(t).offline),
    counts: countsOf(topics),
    ...(kind === 'series' ? { parts: topics.map((t) => ({ part: t.series?.part ?? 0, title: t.meta.title, counts: countsOf([t]) })) } : {}),
    data,
  };
}

export async function shareText(topics: Topic[], kind: ShareKind): Promise<string> {
  return JSON.stringify(await makeShare(topics, kind), null, 2) + '\n';
}

export type Decoded = { ok: true; kind: ShareKind; topics: Topic[] } | { ok: false; error: string };

/** A share object back to validated topics. Only `version`, `kind`, `hash` and `data` are read. */
export async function decodeShare(v: unknown): Promise<Decoded> {
  const f = v as Partial<ShareFile>;
  if (typeof f.version === 'number' && f.version > 1) return { ok: false, error: TOO_NEW };
  if (f.version !== 1) return { ok: false, error: DAMAGED };
  if (typeof f.data !== 'string' || typeof f.hash !== 'string' || (await sha256Hex(f.data)) !== f.hash) return { ok: false, error: DAMAGED };
  let raw: unknown;
  try {
    raw = decodeJson(f.data);
  } catch {
    return { ok: false, error: DAMAGED };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: DAMAGED };
  const topics: Topic[] = [];
  for (const r of raw) {
    const val = validateTopic(r);
    if (!val.topic) return { ok: false, error: formatIssue(val.errors[0] ?? { message: DAMAGED }) };
    topics.push(val.topic);
  }
  const kind: ShareKind = f.kind === 'series' ? 'series' : 'topic';
  if (kind === 'series' && !isWholeSeries(topics)) return { ok: false, error: DAMAGED };
  if (kind === 'topic' && topics.length > 1) return { ok: false, error: DAMAGED };
  return { ok: true, kind, topics };
}

/** Parts 1..of each once, in order, all with one series id. */
function isWholeSeries(ts: Topic[]): boolean {
  const s = ts[0].series;
  if (!s?.id || s.of !== ts.length) return false;
  return ts.every((t, i) => t.series?.id === s.id && t.series?.of === s.of && t.series?.part === i + 1);
}

const parseObject = (text: string): unknown => {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

/** The share object in `text`, if the text is one (BOM and surrounding whitespace allowed). */
export function shareObjectIn(text: string): unknown | null {
  const v = parseObject(text);
  return isShareObject(v) ? v : null;
}

/** A folder file's text, plain topic or share file, as a validation. */
export async function readTopicText(text: string, opts: ValidateOptions = {}): Promise<Validation> {
  const share = shareObjectIn(text);
  if (!share) return validateTopicText(text, opts);
  const d = await decodeShare(share);
  if (!d.ok) return { topic: null, errors: [{ message: d.error }], warnings: [] };
  if (d.topics.length > 1) return { topic: null, errors: [{ message: SEVERAL }], warnings: [] };
  return validateTopic(d.topics[0], opts);
}

// ---- Dedupe and saving (Import view) ----

/** A folder file whose topic validates. */
export type LocalTopic = { name: string; topic: Topic };

export async function localTopics(files: TopicFile[]): Promise<LocalTopic[]> {
  const out: LocalTopic[] = [];
  for (const f of files) {
    if (f.text == null) continue;
    const v = await readTopicText(f.text);
    if (v.topic) out.push({ name: f.name, topic: v.topic });
  }
  return out;
}

/** 'version': the library has this share id with other content; `local` are its files. */
export type ShareMatch = { kind: 'none' } | { kind: 'same' } | { kind: 'version'; local: LocalTopic[] };

export async function matchShare(incoming: Topic[], kind: ShareKind, local: LocalTopic[]): Promise<ShareMatch> {
  const id = await shareIdOf(incoming);
  const matched = local.filter((l) => (kind === 'series' ? l.topic.series?.id === id : l.topic.meta.id === id));
  if (matched.length) {
    const same =
      kind === 'series'
        ? matched.length === incoming.length &&
          incoming.every((t) => matched.some((l) => l.topic.series?.part === t.series?.part && sameTopic(l.topic, t)))
        : matched.some((l) => sameTopic(l.topic, incoming[0]));
    return same ? { kind: 'same' } : { kind: 'version', local: matched };
  }
  const copy = incoming.every((t) => local.some((l) => sameTopic(l.topic, { ...t, session: l.topic.session })));
  return copy ? { kind: 'same' } : { kind: 'none' };
}

const asSaved = (t: Topic): Topic => {
  const { continues: _, ...rest } = t;
  return { ...rest, format: 'moyus-desk/topic' };
};

/**
 * Ids for a shared import. 'new' keeps the incoming ids unless missing or already used in the
 * library (an unrelated topic); 'keep-both' gives every topic and the series fresh ids.
 */
export function sharedForSave(incoming: Topic[], local: LocalTopic[], mode: 'new' | 'keep-both', newId: () => string = () => crypto.randomUUID()): Topic[] {
  const ids = new Set(local.map((l) => l.topic.meta.id).filter(Boolean));
  const seriesIds = new Set(local.map((l) => l.topic.series?.id).filter(Boolean));
  const s = incoming[0].series?.id;
  const seriesId = mode === 'keep-both' || !s || seriesIds.has(s) ? newId() : s;
  return incoming.map((t) => {
    const id = t.meta.id;
    const out: Topic = { ...asSaved(t), meta: { ...t.meta, id: mode === 'keep-both' || !id || ids.has(id) ? newId() : id } };
    if (t.series) out.series = { ...t.series, id: seriesId };
    return out;
  });
}

type NewFile = { name: string; text: string };

/** One .moyu file per topic, unique names; a single topic with `restore` goes back under that name. */
export async function planSharedSave(topics: Topic[], taken: string[], restore?: string | null): Promise<NewFile[]> {
  const names = [...taken];
  const out: NewFile[] = [];
  for (const t of topics) {
    const name = restore && topics.length === 1 ? restore : fileNameFor(t.meta.title, names, SHARE_EXT);
    names.push(name);
    out.push({ name, text: await shareText([t], 'topic') });
  }
  return out;
}

/** Replace: the matched files take the new content under their names; parts the new version lacks go. */
export async function planReplace(incoming: Topic[], kind: ShareKind, matched: LocalTopic[], taken: string[]): Promise<{ writes: NewFile[]; deletes: string[] }> {
  const names = [...taken];
  const writes: NewFile[] = [];
  for (const t of incoming) {
    const old = kind === 'series' ? matched.find((l) => l.topic.series?.part === t.series?.part) : matched[0];
    const name = old?.name ?? fileNameFor(t.meta.title, names, SHARE_EXT);
    names.push(name);
    writes.push({ name, text: await shareText([asSaved(t)], 'topic') });
  }
  const kept = new Set(writes.map((w) => w.name));
  return { writes, deletes: matched.map((l) => l.name).filter((n) => !kept.has(n)) };
}

// ---- Export (library Share…) ----

export type ExportTarget = { kind: 'share'; source: string } | { kind: 'share-series'; id: string };
export type Export = { ok: true; defaultName: string; text: string } | { ok: false; error: string };

/** The .moyu file for a library row or series card, built from the folder files only. */
export async function buildExport(target: ExportTarget, files: TopicFile[]): Promise<Export> {
  if (target.kind === 'share') {
    const f = files.find((x) => x.name === target.source);
    const v = f?.text != null ? await readTopicText(f.text) : null;
    if (!v?.topic) return { ok: false, error: `${target.source} has errors; fix it before sharing.` };
    return { ok: true, defaultName: fileNameFor(v.topic.meta.title, [], SHARE_EXT), text: await shareText([v.topic], 'topic') };
  }
  const members = (await localTopics(files)).map((l) => l.topic).filter((t) => t.series?.id === target.id);
  const first = members.find((t) => t.series?.part === 1);
  const of = first?.series?.of ?? Math.max(1, ...members.map((t) => t.series?.of ?? 1));
  const parts: Topic[] = [];
  for (let n = 1; n <= of; n++) {
    const p = members.find((t) => t.series?.part === n && t.series.of === of);
    if (!p) return { ok: false, error: `Part ${n}'s file is missing or has errors` };
    parts.push(p);
  }
  return { ok: true, defaultName: fileNameFor(parts[0].meta.title, [], SHARE_EXT), text: await shareText(parts, 'series') };
}
