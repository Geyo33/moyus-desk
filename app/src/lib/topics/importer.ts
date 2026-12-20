// Import screen logic: one paste → the next step. Long topics come over several
// replies ("continues": true); the replies so far are kept as a draft and merged.
import { extractTopicBlocks } from './extract';
import { buildFixPrompt, buildResendPrompt } from './fixPrompt';
import { validateTopic, type Issue } from './validate';
import type { Topic } from './schema';
import { addBlocks, seriesOf, type SeriesDraft, type SeriesStep } from './series';

/** A long topic waiting for its next reply: the first block's object with all exercises so far. */
export type Draft = { kind?: 'topic'; topic: Record<string, unknown>; replies: number };

export type Step =
  | { kind: 'nothing' }
  | { kind: 'several' }
  | { kind: 'more'; draft: Draft; exercises: number; title: string }
  | { kind: 'ask-discard'; draft: Draft; title: string }
  /** A reply during a draft couldn't be read: the draft stays, the model resends that reply. */
  | { kind: 'resend'; draft: Draft; prompt: string }
  | { kind: 'problems'; title: string | null; errors: Issue[]; fixPrompt: string }
  | { kind: 'ready'; topic: Topic; warnings: Issue[] }
  /** Parts of a series: collecting, complete, or a single topic pasted mid-series. */
  | { kind: 'series'; step: SeriesStep };

type Obj = Record<string, unknown>;

const titleOf = (o: Obj): string => {
  const t = (o.meta as { title?: unknown } | undefined)?.title;
  return typeof t === 'string' ? t : '';
};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id?: unknown }).id : undefined);
/** Titles compare trimmed, in any case; '' = no title. */
const key = (o: Obj) => titleOf(o).trim().toLowerCase();
/** `next` repeats an exercise id of `base`: a fresh start, not the following reply. */
const repeats = (base: Obj, next: Obj) => {
  const have = new Set(list(base.exercises).map(idOf));
  return list(next.exercises).some((e) => have.has(idOf(e)));
};

/**
 * Several blocks in one paste as one: the replies of a long topic pasted together are merged, and
 * the same topic sent again (a model correcting itself) keeps the later one. Null: different topics.
 */
function fold(values: Obj[]): { block: Obj; count: number } | null {
  let block = values[0];
  let count = 1;
  for (const next of values.slice(1)) {
    const same = key(next) === key(block);
    if (block.continues === true && (!key(next) || same) && !repeats(block, next)) {
      block = merge(block, next);
      count++;
    } else if (same && (key(next) || repeats(block, next))) {
      block = next;
      count = 1;
    } else return null;
  }
  return { block, count };
}

/** The draft with the next reply's exercises (and new lessons) added; meta, session, series stay. */
export function merge(base: Obj, next: Obj): Obj {
  const lessons = list(base.lessons);
  const known = new Set(lessons.map(idOf));
  const added = list(next.lessons).filter((l) => !known.has(idOf(l)));
  return { ...base, lessons: [...lessons, ...added], exercises: [...list(base.exercises), ...list(next.exercises)], continues: next.continues };
}

function finish(o: Obj): Step {
  const { continues: _, ...rest } = o;
  const v = validateTopic(rest);
  if (v.topic) return { kind: 'ready', topic: v.topic, warnings: v.warnings };
  return { kind: 'problems', title: titleOf(rest) || null, errors: v.errors, fixPrompt: buildFixPrompt(v.errors, { cutOff: false }) };
}

const isSeriesDraft = (d: Draft | SeriesDraft | null): d is SeriesDraft => d?.kind === 'series';

export function readPaste(text: string, anyDraft: Draft | SeriesDraft | null): Step {
  const blocks = extractTopicBlocks(text);
  if (blocks.length === 0) return { kind: 'nothing' };
  if (isSeriesDraft(anyDraft)) return { kind: 'series', step: addBlocks(blocks, anyDraft) };
  const draft = anyDraft;
  const part = blocks.find((b) => b.ok && seriesOf(b.value));
  if (part && part.ok) {
    if (draft) return { kind: 'ask-discard', draft, title: titleOf(draft.topic) };
    return { kind: 'series', step: addBlocks(blocks, null) };
  }
  const bad = blocks.find((b) => !b.ok);
  if (bad && !bad.ok) {
    if (draft) return { kind: 'resend', draft, prompt: buildResendPrompt() };
    const errors = [{ message: `The reply was cut off or isn't valid JSON (${bad.error})` }];
    return { kind: 'problems', title: null, errors, fixPrompt: buildFixPrompt(errors, { cutOff: bad.cutOff }) };
  }
  const values = blocks.map((b) => (b.ok ? b.value : {}));
  const folded = fold(values);
  if (!folded) return { kind: 'several' };
  const { block, count } = folded;

  let topic: Obj;
  let replies: number;
  if (draft) {
    // A different title means another topic; a reply with no title (or the same one, any case) continues.
    // Exercise ids already in the draft: the model started over (a new chat), not the next part.
    if ((key(block) && key(block) !== key(draft.topic)) || repeats(draft.topic, block)) return { kind: 'ask-discard', draft, title: titleOf(draft.topic) };
    topic = merge(draft.topic, block);
    replies = draft.replies + count;
  } else {
    topic = block;
    replies = count;
  }
  if (topic.continues === true) {
    return { kind: 'more', draft: { topic, replies }, exercises: list(topic.exercises).length, title: titleOf(topic) };
  }
  return finish(topic);
}
