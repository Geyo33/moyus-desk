// Topic validator (core spec § Topic creation flow step 6). Errors block a topic; warnings don't.
// Messages read like the fix-prompt examples, so the Import screen pastes them straight into a fix prompt.
import type { z } from 'zod';
import { normalizeText } from './normalize';
import { parseTopicText } from './parse';
import { TopicSchema, clozeParts, contentOf, topicSchema, type Exercise, type Topic } from './schema';

export type Issue = { exerciseId?: string; variant?: number; message: string };
/** The file's exercise count differs from its exercisesPerCycle (the Import view swaps it for the create form's). */
export function countWarning(n: number, perCycle: number, fromForm = false): Issue {
  return { message: fromForm ? `File has ${n} exercises; your form asked for ${perCycle}` : `File has ${n} exercises; exercisesPerCycle is ${perCycle}` };
}

export type Validation = { topic: Topic | null; errors: Issue[]; warnings: Issue[] };
/** minPerCycle: a lower exercisesPerCycle floor than 10 (dev quick-check sample only). */
export type ValidateOptions = { minPerCycle?: number };

export function formatIssue(i: Issue): string {
  if (!i.exerciseId) return i.message;
  return `${i.exerciseId}${i.variant ? `, variant ${i.variant}` : ''}: ${i.message}`;
}

export function validateTopicText(text: string, opts: ValidateOptions = {}): Validation {
  const r = parseTopicText(text);
  if (!r.ok) return { topic: null, errors: [{ message: r.error }], warnings: [] };
  return validateTopic(r.value, opts);
}

export function validateTopic(raw: unknown, opts: ValidateOptions = {}): Validation {
  const schema = opts.minPerCycle === undefined ? TopicSchema : topicSchema(opts.minPerCycle);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { topic: null, errors: schemaIssues(raw, parsed.error), warnings: [] };
  // A one-part "series" is a plain topic (else a lone series card, and its share id would not match).
  const { series, ...rest } = parsed.data;
  const topic: Topic = series && series.of < 2 && series.part <= series.of ? rest : parsed.data;
  const errors = contentErrors(topic);
  const warnings = contentWarnings(topic);
  return { topic: errors.length ? null : topic, errors, warnings };
}

function schemaIssues(raw: unknown, err: z.ZodError): Issue[] {
  const exercises = (raw as { exercises?: unknown[] } | null)?.exercises;
  return err.issues.map((iss) => {
    const path = [...iss.path];
    if (path[0] === 'exercises' && typeof path[1] === 'number') {
      const n = path[1];
      const id = (exercises?.[n] as { id?: unknown } | undefined)?.id;
      const issue: Issue = { exerciseId: typeof id === 'string' ? id : `exercise #${n + 1}`, message: '' };
      let rest = path.slice(2);
      if (rest[0] === 'variants' && typeof rest[1] === 'number') {
        issue.variant = rest[1] + 1;
        rest = rest.slice(2);
      }
      issue.message = `${rest.length ? rest.join('.') : 'exercise'}: ${iss.message}`;
      return issue;
    }
    return { message: `${path.length ? path.join('.') : 'file'}: ${iss.message}` };
  });
}

function firstDuplicate(items: string[]): string | undefined {
  const seen = new Set<string>();
  for (const s of items) {
    if (seen.has(s)) return s;
    seen.add(s);
  }
}

/** Every version of an exercise: the original (variant undefined) and each variant (1-based). */
function versions(ex: Exercise): { variant?: number; c: Exercise }[] {
  return [{ c: ex }, ...ex.variants.map((_, i) => ({ variant: i + 1, c: contentOf(ex, i + 1) }))];
}

function contentErrors(t: Topic): Issue[] {
  const errors: Issue[] = [];
  if (t.continues) errors.push({ message: 'Only the first part of a long reply ("continues": true). Import it with Import ▸ Paste to add the rest.' });
  if (t.series && t.series.part > t.series.of) errors.push({ message: `series.part is ${t.series.part} but series.of is ${t.series.of}` });

  const lessonIds = t.lessons.map((l) => l.id);
  const dupLesson = firstDuplicate(lessonIds);
  if (dupLesson) errors.push({ message: `Duplicate lesson id "${dupLesson}"` });

  const seenIds = new Set<string>();
  for (const ex of t.exercises) {
    const at = (message: string, variant?: number) => errors.push({ exerciseId: ex.id, variant, message });
    if (seenIds.has(ex.id)) at(`Duplicate exercise id "${ex.id}"`);
    seenIds.add(ex.id);
    if (!lessonIds.includes(ex.lesson)) at(`lesson "${ex.lesson}" does not exist`);
    if (ex.type === 'open' && ex.grading !== 'llm') at('grading must be "llm" for open exercises');
    if (ex.type !== 'open' && ex.grading !== 'auto') at(`grading must be "auto" for type ${ex.type}`);
    for (const { variant, c } of versions(ex)) for (const m of versionErrors(c)) at(m, variant);
  }
  return errors;
}

function versionErrors(c: Exercise): string[] {
  const out: string[] = [];
  switch (c.type) {
    case 'mcq': {
      const n = c.choices.length;
      const { correct } = c.answer;
      if (correct.length === 0) out.push('answer.correct is empty');
      const bad = correct.filter((i) => i < 0 || i >= n);
      if (bad.length) out.push(`answer.correct is [${correct.join(', ')}] but there are only ${n} choices (indexes 0-${n - 1})`);
      const dupIndex = firstDuplicate(correct.map(String));
      if (dupIndex !== undefined) out.push(`answer.correct lists index ${dupIndex} twice`);
      const dupChoice = firstDuplicate(c.choices.map((s) => normalizeText(s, { caseSensitive: true })));
      if (dupChoice !== undefined) out.push(`choice "${dupChoice}" appears twice`);
      break;
    }
    case 'cloze': {
      const blanks = clozeParts(c.prompt).length - 1;
      if (blanks !== c.answer.blanks.length) {
        out.push(`prompt has ${blanks} blanks (___) but answer.blanks has ${c.answer.blanks.length}`);
      }
      c.answer.blanks.forEach((b, i) => {
        if (b.filter((s) => s.trim()).length === 0) out.push(`blank ${i + 1} has no accepted answer`);
      });
      break;
    }
    case 'ordering': {
      if (c.answer.order.length < 2) out.push('answer.order needs at least 2 items');
      const dup = firstDuplicate(c.answer.order);
      if (dup !== undefined) out.push(`item "${dup}" appears twice`);
      break;
    }
    case 'matching': {
      if (c.answer.pairs.length < 2) out.push('answer.pairs needs at least 2 pairs');
      const dupL = firstDuplicate(c.answer.pairs.map((p) => p[0]));
      if (dupL !== undefined) out.push(`left item "${dupL}" appears twice`);
      const dupR = firstDuplicate(c.answer.pairs.map((p) => p[1]));
      if (dupR !== undefined) out.push(`right item "${dupR}" appears twice`);
      break;
    }
    case 'numeric':
      if (c.answer.tolerance < 0) out.push('answer.tolerance is negative');
      break;
    case 'short_text':
      if (c.answer.accepted.filter((s) => s.trim()).length === 0) out.push('answer.accepted has no answer');
      break;
    case 'open':
      if (c.answer.rubric.length === 0) out.push('answer has no rubric');
      break;
  }
  return out;
}

const COUNT_HINTS = [
  /select (all|every)/i,
  /choose (all|every)/i,
  /all that apply/i,
  /plusieurs réponses/i,
  /toutes les réponses/i,
];
const CJK = new Set(['zh', 'ja', 'ko']);
const VARIANT_SHARE = 0.7;
const MAX_PROMPT = 600;

/** Correct answers that should not repeat across exercises or variants. */
function answerSignatures(c: Exercise): string[] {
  switch (c.type) {
    case 'mcq':
      return [c.answer.correct.map((i) => c.choices[i] ?? '').map((s) => normalizeText(s)).sort().join(' + ')];
    case 'short_text':
      return c.answer.accepted.map((s) => normalizeText(s));
    case 'cloze':
      return [c.answer.blanks.map((b) => normalizeText(b[0] ?? '')).join(' / ')];
    case 'numeric':
      return [`${c.answer.value}${c.answer.unit ? ' ' + normalizeText(c.answer.unit) : ''}`];
    default:
      return [];
  }
}

function contentWarnings(t: Topic): Issue[] {
  const warnings: Issue[] = [];
  const n = t.exercises.length;
  const withVariant = t.exercises.filter((e) => e.variants.length > 0).length;
  if (withVariant < VARIANT_SHARE * n) {
    warnings.push({ message: `Only ${withVariant} of ${n} exercises have a variant (70% or more expected)` });
  }
  if (n !== t.session.exercisesPerCycle) warnings.push(countWarning(n, t.session.exercisesPerCycle));

  const cjk = CJK.has(t.meta.targetLanguage ?? '');
  const firstSeen = new Map<string, string>(); // signature → "ex-001" / "ex-001, variant 1"
  for (const ex of t.exercises) {
    for (const { variant, c } of versions(ex)) {
      const at = (message: string) => warnings.push({ exerciseId: ex.id, variant, message });
      const label = formatIssue({ exerciseId: ex.id, variant, message: '' }).replace(/: $/, '');
      if (c.prompt.length > MAX_PROMPT) at(`prompt is longer than ${MAX_PROMPT} characters (${c.prompt.length})`);
      if (c.type === 'mcq' && COUNT_HINTS.some((r) => r.test(c.prompt))) at('prompt hints how many choices are correct');
      if (c.type === 'short_text') {
        const long = c.answer.accepted.find((a) =>
          cjk ? [...normalizeText(a).replace(/\s/g, '')].length > 8 : a.trim().split(/\s+/).length > 4,
        );
        if (long !== undefined) at(`accepted answer "${long}" is longer than a short phrase`);
      }
      for (const sig of new Set(answerSignatures(c))) {
        if (!sig) continue;
        const prev = firstSeen.get(sig);
        if (prev) at(`same correct answer as ${prev} ("${sig}")`);
        else firstSeen.set(sig, label);
      }
    }
  }
  return warnings;
}
