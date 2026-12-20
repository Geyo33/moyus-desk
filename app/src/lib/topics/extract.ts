// Topic JSON out of a pasted chat reply or a file. Unlike `parse.ts`, which
// reads one folder file, this keeps every topic-shaped block, in order, and flags a cut-off reply.

/** A failed block keeps its raw text, so the series screen can still tell which part it was. */
export type Block = { ok: true; value: Record<string, unknown> } | { ok: false; error: string; cutOff: boolean; raw: string };

/** A fence opens and closes at the start of a line (backticks inside a line are text); no close = cut off. */
const FENCE = /^```([^\n`]*)\n([\s\S]*?)(^```|(?![\s\S]))/gm;

const isTopic = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  ('exercises' in v || (typeof (v as { format?: unknown }).format === 'string' && (v as { format: string }).format.endsWith('/topic')));

const parseJson = (s: string): { ok: true; value: unknown } | { ok: false; error: string } => {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${(e as Error).message}` };
  }
};

/** JSON.parse; text copied from a rendered page may be indented with no-break spaces, so retry without them. */
function tryParse(s: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const r = parseJson(s);
  if (r.ok || !s.includes('\u00A0')) return r;
  const again = parseJson(s.replace(/\u00A0/g, ' '));
  return again.ok ? again : r;
}

/** Topic-shaped JSON blocks in a chat reply or file, in order. */
export function extractTopicBlocks(text: string): Block[] {
  const t = text.replace(/^\uFEFF/, '');
  const whole = tryParse(t);
  if (whole.ok) return isTopic(whole.value) ? [{ ok: true, value: whole.value }] : [];

  const blocks: Block[] = [];
  let fenced = false;
  for (const m of t.matchAll(FENCE)) {
    fenced = true;
    const [, lang, body, close] = m;
    const r = tryParse(body);
    if (r.ok) {
      if (isTopic(r.value)) blocks.push({ ok: true, value: r.value });
    } else if (lang.trim().toLowerCase() === 'json' || body.includes('"exercises"')) {
      blocks.push({ ok: false, error: r.error, cutOff: close !== '```', raw: body });
    }
  }
  if (fenced) return blocks;

  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  const r = tryParse(t.slice(start, end + 1));
  if (r.ok) return isTopic(r.value) ? [{ ok: true, value: r.value }] : [];
  return t.includes('"exercises"') ? [{ ok: false, error: r.error, cutOff: false, raw: t }] : [];
}
