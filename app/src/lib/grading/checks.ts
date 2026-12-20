// Checks on a grading reply (grading-prompt.md § Request and reply, checks 1–4). Pure.
// Errors are short English lines naming the id: the model reads them in the retry.
import type { GradeItem } from './request';

export type ItemResult = { points: number[]; feedback: string | null };
export type CheckResult = { ok: true; results: Map<string, ItemResult> } | { ok: false; errors: string[] };

const MAX_FEEDBACK = 400;

export function checkReply(text: string, items: GradeItem[]): CheckResult {
  const parsed = parseLoose(text);
  if (parsed === undefined) return { ok: false, errors: ['The reply is not valid JSON.'] };
  const list = (parsed as { results?: unknown } | null)?.results;
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray(list)) {
    return { ok: false, errors: ['The reply needs one object with a "results" array.'] };
  }

  const want = new Map(items.map((it) => [it.id, it.kind === 'open' ? it.rubric.length : 1]));
  const errors: string[] = [];
  const results = new Map<string, ItemResult>();
  const seen = new Set<string>();
  for (const r of list as unknown[]) {
    const id = (r as { id?: unknown })?.id;
    if (typeof r !== 'object' || r === null || typeof id !== 'string') {
      errors.push('A result has no "id".');
      continue;
    }
    const credits = want.get(id);
    if (credits === undefined) {
      errors.push(`Unknown id "${id}".`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`Id "${id}" appears more than once.`);
      continue;
    }
    seen.add(id);
    const { points, error } = checkPoints(id, (r as { points?: unknown }).points, credits);
    if (error) errors.push(error);
    else results.set(id, { points: points!, feedback: cleanFeedback((r as { feedback?: unknown }).feedback) });
  }
  for (const id of want.keys()) if (!seen.has(id)) errors.push(`Id "${id}" is missing.`);
  return errors.length ? { ok: false, errors } : { ok: true, results };
}

/** JSON.parse after stripping code fences; failing that, the outermost {...}. undefined = no JSON. */
function parseLoose(text: string): unknown {
  let t = text.trim();
  const fence = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/.exec(t);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return undefined;
    try {
      return JSON.parse(t.slice(a, b + 1));
    } catch {
      return undefined;
    }
  }
}

function checkPoints(id: string, raw: unknown, credits: number): { points?: number[]; error?: string } {
  const need = `${credits} credit${credits === 1 ? '' : 's'}`;
  if (!Array.isArray(raw)) return { error: `"${id}": "points" must be an array of ${need}.` };
  const nums = raw.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
  if (nums.some((n) => !Number.isFinite(n))) return { error: `"${id}": every credit must be 0, 0.5 or 1.` };
  // An all-zero array of the wrong length scores 0 either way: accept it.
  if (nums.length !== credits && !(nums.every((n) => n === 0))) {
    return { error: `"${id}": "points" needs ${need}, got ${nums.length}.` };
  }
  if (nums.length !== credits) return { points: new Array(credits).fill(0) };
  return { points: nums.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 2) / 2) };
}

/** Empty → null; over 400 chars → cut at the last sentence end, or at 400 with "…". */
function cleanFeedback(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t) return null;
  if (t.length <= MAX_FEEDBACK) return t;
  const head = t.slice(0, MAX_FEEDBACK);
  const end = Math.max(...['.', '!', '?', '。', '！', '？'].map((c) => head.lastIndexOf(c)));
  return end > 0 ? head.slice(0, end + 1) : head.slice(0, MAX_FEEDBACK - 1) + '…';
}
