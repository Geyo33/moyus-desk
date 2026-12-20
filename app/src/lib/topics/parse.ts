// Topic text → JSON value. Accepts a bare JSON file, a file with a BOM, or a saved chat reply
// with the topic in a fenced code block (core spec § Topic creation flow step 5).

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

const JSON_FENCE = /```json[^\n]*\n([\s\S]*?)```/i;
const ANY_FENCE = /```[^\n]*\n([\s\S]*?)```/;

export function parseTopicText(text: string): ParseResult {
  const t = text.replace(/^\uFEFF/, '');
  let firstError: unknown;
  try {
    return { ok: true, value: JSON.parse(t) };
  } catch (e) {
    firstError = e;
  }
  const block = JSON_FENCE.exec(t)?.[1] ?? ANY_FENCE.exec(t)?.[1];
  if (block !== undefined) {
    try {
      return { ok: true, value: JSON.parse(block) };
    } catch (e) {
      firstError = e;
    }
  }
  return { ok: false, error: `Not valid JSON: ${(firstError as Error).message}` };
}
