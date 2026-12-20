// The results view's data. Pure. Built only from a revealed exam.
import { contentOf, type Exercise } from '../topics/schema';
import type { CycleKind, ExamDetail, ExamRow } from './repo';

export type ResultsItem = {
  lessonTitle: string;
  prompt: string;
  yourAnswer: string;
  rightAnswer: string;
  score: number;
  explanation: string;
  kind: 'auto' | 'open';
  /** Its own pass: open items against their passMark, others at 1. */
  passed: boolean;
  /** The model's feedback (open and llmFallback items), or the empty-answer line. */
  feedback: string | null;
};
export type ResultsPayload = {
  examId: number;
  topicTitle: string;
  kind: CycleKind;
  date: string;
  score: number;
  passed: boolean;
  passScore: number;
  /** Paid at reveal; 0 for fails and replays; null on old unpaid exams. */
  points: number | null;
  /** The one-time first-pass bonus this exam earned, or null. */
  bonus: number | null;
  items: ResultsItem[];
  lessons: { title: string; summary: string }[];
  history: { examId: number; date: string; kind: CycleKind; score: number; passed: boolean; points: number | null }[];
};

const NONE = '—';
const isObj = (a: unknown): a is Record<string, unknown> => typeof a === 'object' && a !== null;
const str = (s: unknown) => (typeof s === 'string' && s.trim() ? s : NONE);
const pairText = (p: [string, string]) => `${p[0]} – ${p[1]}`;
const numberText = (v: number, unit: string | null) => (unit ? `${v} ${unit}` : String(v));

/** The user's answer as text. '—' for none or a wrong shape. */
export function formatAnswer(ex: Exercise, answer: unknown): string {
  if (!isObj(answer)) return NONE;
  switch (ex.type) {
    case 'mcq': {
      if (!Array.isArray(answer.selected)) return NONE;
      const sel = new Set(answer.selected);
      const picked = ex.choices.filter((_, i) => sel.has(i));
      return picked.length ? picked.join('; ') : NONE;
    }
    case 'true_false':
      return typeof answer.value === 'boolean' ? (answer.value ? 'True' : 'False') : NONE;
    case 'numeric':
    case 'short_text':
      return str(answer.text);
    case 'cloze':
      return Array.isArray(answer.blanks) ? answer.blanks.map(str).join(' / ') : NONE;
    case 'ordering':
      return Array.isArray(answer.order) && answer.order.length ? answer.order.map(str).join(' → ') : NONE;
    case 'matching':
      return Array.isArray(answer.pairs) && answer.pairs.length
        ? answer.pairs.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2).map(pairText).join('; ')
        : NONE;
    case 'open':
      return str(answer.text);
  }
}

/** The right answer as text. */
export function formatKey(ex: Exercise): string {
  switch (ex.type) {
    case 'mcq':
      return ex.choices.filter((_, i) => ex.answer.correct.includes(i)).join('; ');
    case 'true_false':
      return ex.answer.value ? 'True' : 'False';
    case 'numeric':
      return numberText(ex.answer.value, ex.answer.unit);
    case 'short_text':
      return ex.answer.accepted[0];
    case 'cloze':
      return ex.answer.blanks.map((b) => b[0] ?? NONE).join(' / ');
    case 'ordering':
      return ex.answer.order.join(' → ');
    case 'matching':
      return ex.answer.pairs.map(pairText).join('; ');
    case 'open':
      return ex.answer.reference;
  }
}

function shown(ex: Exercise, variantIndex: number): Exercise {
  try {
    return contentOf(ex, variantIndex);
  } catch {
    return ex;
  }
}

export function buildResults(d: ExamDetail, history: ExamRow[], bonus: number | null = null): ResultsPayload {
  const { exam, topic } = d;
  const items = [...d.items]
    .sort((a, b) => a.position - b.position)
    .flatMap((it): ResultsItem[] => {
      const ex = topic.exercises.find((e) => e.id === it.exerciseId);
      if (!ex) return [];
      const c = shown(ex, it.variantIndex);
      return [{
        lessonTitle: topic.lessons.find((l) => l.id === ex.lesson)?.title ?? '',
        prompt: c.prompt,
        yourAnswer: formatAnswer(c, it.answer),
        rightAnswer: formatKey(c),
        score: it.score,
        explanation: c.explanation,
        kind: c.type === 'open' ? 'open' : 'auto',
        passed: it.passed ?? it.score >= 1,
        feedback: it.feedback,
      }];
    });
  return {
    examId: exam.id,
    topicTitle: topic.meta.title,
    kind: exam.kind,
    date: exam.revealedAt ?? exam.gradedAt,
    score: exam.score,
    passed: exam.passed,
    passScore: topic.session.passScore,
    points: exam.points,
    bonus,
    items,
    lessons: topic.lessons.map((l) => ({ title: l.title, summary: l.summary })),
    history: history.map((h) => ({ examId: h.id, date: h.revealedAt ?? h.gradedAt, kind: h.kind, score: h.score, passed: h.passed, points: h.points })),
  };
}
