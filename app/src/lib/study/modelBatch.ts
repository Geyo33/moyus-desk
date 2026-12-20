// Exam items the model grades (core spec § Grading). Pure.
import type { ItemResult } from '../grading/checks';
import type { GradeBatch, GradeItem } from '../grading/request';
import { normalizeText } from '../topics/normalize';
import { contentOf, type Exercise, type Topic } from '../topics/schema';
import { fallbackScore, gradeItem, itemPassed, openScore } from './grade';

export type ExamInput = { exerciseId: string; variantIndex: number; answer: unknown };
export type ItemGrade = {
  exerciseId: string;
  score: number;
  passed: boolean;
  /** The model hasn't graded it yet (score 0 until then). */
  pending: boolean;
  feedback: string | null;
  points: number[] | null;
};

export const EMPTY_FEEDBACK = 'No answer was given.';

const textOf = (answer: unknown): string =>
  typeof answer === 'object' && answer !== null && typeof (answer as { text?: unknown }).text === 'string'
    ? (answer as { text: string }).text
    : '';

function exerciseOf(topic: Topic, id: string): Exercise {
  const ex = topic.exercises.find((e) => e.id === id);
  if (!ex) throw new Error(`${id} is not in ${topic.meta.title}`);
  return ex;
}

/** The exercise as shown; a bad variant index gives the original. */
function shownOf(topic: Topic, it: { exerciseId: string; variantIndex: number }): Exercise {
  const ex = exerciseOf(topic, it.exerciseId);
  try {
    return contentOf(ex, it.variantIndex);
  } catch {
    return ex;
  }
}

/** How an item is graded: by code, by the model, or as an empty open answer (0, not sent). */
export function needsModel(shown: Exercise, answer: unknown, modelGrading: boolean): 'model' | 'empty' | 'auto' {
  if (shown.type === 'open') return textOf(answer).trim() ? 'model' : 'empty';
  if (shown.type === 'short_text' && shown.llmFallback && modelGrading) {
    const text = textOf(answer);
    const opts = { caseSensitive: shown.answer.caseSensitive, accents: shown.answer.accents };
    const matched = shown.answer.accepted.some((a) => normalizeText(a, opts) === normalizeText(text, opts));
    return !matched && text.trim() ? 'model' : 'auto';
  }
  return 'auto';
}

/** Auto items graded now; model items pending. Throws when an exercise id isn't in the topic. */
export function gradeAll(topic: Topic, items: ExamInput[], modelGrading: boolean): ItemGrade[] {
  return items.map((it) => {
    const shown = shownOf(topic, it);
    const how = needsModel(shown, it.answer, modelGrading);
    if (how === 'model') return { exerciseId: it.exerciseId, score: 0, passed: false, pending: true, feedback: null, points: null };
    if (how === 'empty') return { exerciseId: it.exerciseId, score: 0, passed: false, pending: false, feedback: EMPTY_FEEDBACK, points: null };
    const score = gradeItem(shown, it.answer);
    return { exerciseId: it.exerciseId, score, passed: itemPassed(shown, score), pending: false, feedback: null, points: null };
  });
}

/** The request for the pending items: only the documented fields (no weights, no pass marks). */
export function toGradeBatch(topic: Topic, pending: ExamInput[]): GradeBatch {
  return {
    uiLanguage: topic.meta.uiLanguage,
    targetLanguage: topic.meta.targetLanguage ?? null,
    level: topic.meta.level ?? null,
    items: pending.map((it): GradeItem => {
      const shown = shownOf(topic, it);
      const answer = textOf(it.answer);
      if (shown.type === 'open') {
        return { id: it.exerciseId, kind: 'open', prompt: shown.prompt, reference: shown.answer.reference, rubric: shown.answer.rubric.map((r) => r.point), answer };
      }
      if (shown.type === 'short_text') {
        return { id: it.exerciseId, kind: 'short_text', prompt: shown.prompt, accepted: shown.answer.accepted, answer };
      }
      throw new Error(`${it.exerciseId}: ${shown.type} is not graded by the model`);
    }),
  };
}

/** Checked results → grades. An item missing from `results` throws (checkReply guarantees each id). */
export function applyResults(topic: Topic, pending: ExamInput[], results: Map<string, ItemResult>): ItemGrade[] {
  return pending.map((it) => {
    const shown = shownOf(topic, it);
    const r = results.get(it.exerciseId);
    if (!r) throw new Error(`${it.exerciseId}: no result`);
    const score = shown.type === 'open' ? openScore(shown.answer.rubric, r.points) : fallbackScore(r.points);
    return { exerciseId: it.exerciseId, score, passed: itemPassed(shown, score), pending: false, feedback: r.feedback, points: r.points };
  });
}
