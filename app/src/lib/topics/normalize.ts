// Text normalisation for comparing answers (core spec § Auto grading).
// Used by the validator and the auto graders.

const FINAL_PUNCT = /[.!?。！？，]+$/u;

export function normalizeText(s: string, opts: { caseSensitive?: boolean; accents?: boolean } = {}): string {
  let t = s.normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  t = t.replace(FINAL_PUNCT, '').trimEnd();
  if (!opts.caseSensitive) t = t.toLowerCase();
  if (opts.accents === false) t = t.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
  return t;
}
