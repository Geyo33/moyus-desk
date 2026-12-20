// Auto grading (core spec § Grading). Pure: no DB, no UI.
// Every grader returns 0–1 and never throws: an answer of the wrong shape scores 0.
import { normalizeText } from '../topics/normalize';
import type { Exercise } from '../topics/schema';

const isObj = (a: unknown): a is Record<string, unknown> => typeof a === 'object' && a !== null;
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');
const share = (right: number, total: number) => (total > 0 ? right / total : 0);

/** A plain decimal: optional sign, digits, '.' or ',' as decimal point. No exponents or hex. */
const DECIMAL = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;
/** Digits grouped in threes by one separator, the other one as an optional decimal point. No leading
 *  zero: "0.500" is only ever 0.5. */
const GROUPED_COMMA = /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;
const GROUPED_DOT = /^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/;

function readings(t: string): number[] {
  const out: number[] = [];
  if (DECIMAL.test(t)) out.push(Number(t.replace(',', '.')));
  if (GROUPED_COMMA.test(t)) out.push(Number(t.replaceAll(',', '')));
  if (GROUPED_DOT.test(t)) out.push(Number(t.replaceAll('.', '').replace(',', '.')));
  return [...new Set(out)];
}

/**
 * Every way to read the answer as a number; empty when it isn't one. Trim, then drop `unit` at the
 * end (case-insensitive, optional space). '.' or ',' is the decimal point, and either may group
 * digits in threes, so "1,000" reads as 1 and 1000; "1,000,000" and "12,500.5" read one way.
 */
export function numericReadings(text: string, unit: string | null): number[] {
  let t = text.trim();
  if (readings(t).length === 0 && unit) {
    const u = unit.trim().toLowerCase();
    if (u && t.toLowerCase().endsWith(u)) t = t.slice(0, t.length - u.length).trimEnd();
  }
  return readings(t);
}

/** `ex` is already the variant shown (contentOf). */
export function gradeItem(ex: Exercise, answer: unknown): number {
  if (!isObj(answer)) return 0;
  switch (ex.type) {
    case 'mcq': {
      const sel = answer.selected;
      if (!Array.isArray(sel)) return 0;
      const picked = new Set(sel);
      const correct = new Set(ex.answer.correct);
      let hits = 0;
      let wrong = 0;
      for (const p of picked) {
        if (correct.has(p as number)) hits++;
        else wrong++;
      }
      return Math.max(0, share(hits - wrong, correct.size));
    }
    case 'true_false':
      return typeof answer.value === 'boolean' && answer.value === ex.answer.value ? 1 : 0;
    case 'numeric': {
      if (typeof answer.text !== 'string') return 0;
      const key = ex.answer;
      return numericReadings(answer.text, key.unit).some((n) => Math.abs(n - key.value) <= key.tolerance + 1e-9) ? 1 : 0;
    }
    case 'short_text': {
      if (typeof answer.text !== 'string') return 0;
      const opts = { caseSensitive: ex.answer.caseSensitive, accents: ex.answer.accents };
      const given = normalizeText(answer.text, opts);
      return ex.answer.accepted.some((a) => normalizeText(a, opts) === given) ? 1 : 0;
    }
    case 'cloze': {
      if (!strings(answer.blanks)) return 0;
      const given = answer.blanks;
      const opts = { caseSensitive: false, accents: ex.answer.accents };
      const right = ex.answer.blanks.filter((acc, i) => {
        const g = given[i];
        return typeof g === 'string' && acc.some((a) => normalizeText(a, opts) === normalizeText(g, opts));
      }).length;
      return share(right, ex.answer.blanks.length);
    }
    case 'ordering': {
      if (!strings(answer.order)) return 0;
      const given = answer.order;
      const key = ex.answer.order;
      return share(key.filter((x, i) => given[i] === x).length, key.length);
    }
    case 'matching': {
      const pairs = answer.pairs;
      if (!Array.isArray(pairs)) return 0;
      const given = new Set(pairs.filter(strings).map((p) => JSON.stringify([p[0], p[1]])));
      const key = ex.answer.pairs;
      return share(key.filter((p) => given.has(JSON.stringify(p))).length, key.length);
    }
    case 'open':
      return 0; // graded by the model
  }
}

/** Σ(difficulty × score) / Σ difficulty; 0 for no items. */
export function examScore(items: { difficulty: number; score: number }[]): number {
  const w = items.reduce((s, i) => s + i.difficulty, 0);
  return w > 0 ? items.reduce((s, i) => s + i.difficulty * i.score, 0) / w : 0;
}

export function isPass(score: number, passScore: number): boolean {
  return score + 1e-9 >= passScore;
}

/** Open exercise: Σ credit × weight / Σ weight (core spec § Scores). */
export function openScore(rubric: { weight: number }[], points: number[]): number {
  const w = rubric.reduce((s, r) => s + r.weight, 0);
  return w > 0 ? rubric.reduce((s, r, i) => s + r.weight * (points[i] ?? 0), 0) / w : 0;
}

/** `llmFallback` short_text: a word is right or wrong, so only a full credit counts. */
export function fallbackScore(points: number[]): number {
  return points[0] === 1 ? 1 : 0;
}

/** The item's own pass: open against the shown variant's passMark, every other type at 1. */
export function itemPassed(shown: Exercise, score: number): boolean {
  return shown.type === 'open' ? score + 1e-9 >= shown.answer.passMark : score >= 1;
}
