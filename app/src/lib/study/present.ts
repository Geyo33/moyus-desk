// What the panel may see of an exercise: only what is shown. No answer key, explanation or
// lesson summary ever leaves the companion window before the exam.
import { clozeParts, contentOf, type Exercise, type Topic } from '../topics/schema';
import type { Rng } from './cycle';

export type PanelExercise =
  | { type: 'mcq'; prompt: string; choices: string[] }
  | { type: 'true_false'; prompt: string }
  | { type: 'numeric'; prompt: string; unit: string | null }
  | { type: 'short_text'; prompt: string }
  | { type: 'cloze'; parts: string[] }
  | { type: 'ordering'; prompt: string; items: string[] }
  | { type: 'matching'; prompt: string; left: string[]; right: string[] }
  | { type: 'open'; prompt: string; maxWords: number | null; maxChars: number | null };

export type ExercisePayload = {
  mode: 'cycle' | 'dev';
  topicTitle: string;
  lessonTitle: string;
  targetLanguage: string | null;
  exercise: PanelExercise;
  /** Open exercises of the topic left out because no provider is connected (0 = no banner). */
  openLeftOut: number;
};

/** Stored as answers.answer_json; shapes are fixed: old rows must still read. */
export type Answer =
  | { selected: number[] }
  | { value: boolean }
  | { text: string }
  | { blanks: string[] }
  | { order: string[] }
  | { pairs: [string, string][] };

/** Fisher–Yates; if the result equals `avoid` (2+ items), rotate by one so it never does. */
export function shuffleAwayFrom<T>(items: T[], avoid: T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  const same = out.length === avoid.length && out.every((x, i) => x === avoid[i]);
  if (same && out.length >= 2) out.push(out.shift()!);
  return out;
}

export function toPanelExercise(c: Exercise, rng: Rng): PanelExercise {
  switch (c.type) {
    case 'mcq':
      return { type: 'mcq', prompt: c.prompt, choices: [...c.choices] };
    case 'true_false':
      return { type: 'true_false', prompt: c.prompt };
    case 'numeric':
      return { type: 'numeric', prompt: c.prompt, unit: c.answer.unit ?? null };
    case 'short_text':
      return { type: 'short_text', prompt: c.prompt };
    case 'cloze':
      return { type: 'cloze', parts: clozeParts(c.prompt) };
    case 'ordering':
      return { type: 'ordering', prompt: c.prompt, items: shuffleAwayFrom(c.answer.order, c.answer.order, rng) };
    case 'matching': {
      const right = c.answer.pairs.map((p) => p[1]);
      return { type: 'matching', prompt: c.prompt, left: c.answer.pairs.map((p) => p[0]), right: shuffleAwayFrom(right, right, rng) };
    }
    case 'open':
      return { type: 'open', prompt: c.prompt, maxWords: c.maxWords ?? null, maxChars: c.maxChars ?? null };
  }
}

export function toPayload(topic: Topic, exerciseId: string, variantIndex: number, mode: 'cycle' | 'dev', rng: Rng): ExercisePayload {
  const ex = topic.exercises.find((e) => e.id === exerciseId);
  if (!ex) throw new Error(`${exerciseId} is not in ${topic.meta.title}`);
  return {
    mode,
    topicTitle: topic.meta.title,
    lessonTitle: topic.lessons.find((l) => l.id === ex.lesson)?.title ?? '',
    targetLanguage: topic.meta.targetLanguage ?? null,
    exercise: toPanelExercise(contentOf(ex, variantIndex), rng),
    openLeftOut: 0,
  };
}

/** Han, Hiragana and Katakana: each character counts as a word (no spaces between words). */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const PUNCT = /[\p{P}\p{S}]/u;

/** Words in an open answer: each CJK character, plus each run of other non-space characters. */
export function countWords(text: string): number {
  let n = 0;
  for (const run of text.split(/\s+/)) {
    let inWord = false;
    for (const ch of run) {
      if (CJK.test(ch)) {
        n++;
        inWord = false;
      } else if (PUNCT.test(ch)) {
        // Punctuation never makes a word on its own ("茶!" is one word, "。" none).
      } else if (!inWord) {
        n++;
        inWord = true;
      }
    }
  }
  return n;
}

/** Characters in an open answer, whitespace left out. */
export function countChars(text: string): number {
  return [...text].filter((ch) => !/\s/u.test(ch)).length;
}
