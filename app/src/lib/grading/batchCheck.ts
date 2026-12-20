// Dev check: grading-batch-1.json graded by the app, compared with grading-prompt.md § Expected
// results. Pure. Bar: at least 13 of 16 within 0.15 and on the same side of the pass mark.
import { fallbackScore, openScore } from '../study/grade';
import type { ItemResult } from './checks';

const PASS_MARK = 0.6;
const TOLERANCE = 0.15;
const BAR = 13;

/** weights null = short_text (one credit, 0 or 1). */
export const EXPECTED: { id: string; weights: number[] | null; score: number; pass: boolean }[] = [
  { id: 't01', weights: [2, 1, 2, 1], score: 1, pass: true },
  { id: 't02', weights: [2, 1, 2, 1], score: 0.67, pass: true },
  { id: 't03', weights: [2, 1, 2, 1], score: 0, pass: false },
  { id: 't04', weights: [1, 2, 1, 2], score: 0.5, pass: false },
  { id: 't05', weights: [2, 2, 1], score: 1, pass: true },
  { id: 't06', weights: [2, 2, 1], score: 0.4, pass: false },
  { id: 't07', weights: [2, 1, 2], score: 0.4, pass: false },
  { id: 't08', weights: [2, 3, 3, 2], score: 1, pass: true },
  { id: 't09', weights: [2, 3, 3, 2], score: 0, pass: false },
  { id: 't10', weights: [2, 3, 3, 2], score: 0.7, pass: true },
  { id: 't11', weights: [3, 2, 3, 2], score: 1, pass: true },
  { id: 't12', weights: [3, 2, 3, 2], score: 0, pass: false },
  { id: 't13', weights: [2, 2, 3, 3], score: 0.75, pass: true },
  { id: 't14', weights: [2, 3, 3, 2], score: 0.75, pass: true },
  { id: 't15', weights: null, score: 1, pass: true },
  { id: 't16', weights: null, score: 0, pass: false },
];

export type BatchReport = {
  rows: { id: string; got: number; want: number; ok: boolean }[];
  matched: number;
  /** Rows in the batch. */
  total: number;
  /** t03, t09, t12, t16 at 0; t15 at 1; t06 at 0.5 or less. */
  hardCases: boolean;
  text: string;
};

export function compareBatch(results: Map<string, ItemResult>): BatchReport {
  const rows = EXPECTED.map((e) => {
    const r = results.get(e.id);
    const got = !r ? NaN : e.weights ? openScore(e.weights.map((weight) => ({ weight })), r.points) : fallbackScore(r.points);
    const ok = Number.isFinite(got) && Math.abs(got - e.score) <= TOLERANCE + 1e-9 && got + 1e-9 >= PASS_MARK === e.pass;
    return { id: e.id, got, want: e.score, ok };
  });
  const got = (id: string) => rows.find((r) => r.id === id)!.got;
  const hardCases = ['t03', 't09', 't12', 't16'].every((id) => got(id) === 0) && got('t15') === 1 && got('t06') <= 0.5;
  const matched = rows.filter((r) => r.ok).length;
  const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : ' -- ');
  const text = [
    'id    got   want  ok',
    ...rows.map((r) => `${r.id}   ${fmt(r.got)}  ${fmt(r.want)}  ${r.ok ? 'yes' : 'NO'}`),
    `matched ${matched}/${rows.length} (bar ${BAR})`,
    `hard cases (t03 t09 t12 t16 = 0, t15 = 1, t06 <= 0.5): ${hardCases ? 'held' : 'FAILED'}`,
  ].join('\n');
  return { rows, matched, total: rows.length, hardCases, text };
}
