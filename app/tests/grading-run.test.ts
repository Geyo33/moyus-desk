import { describe, expect, test, vi } from 'vitest';
import { gradeBatch } from '../src/lib/grading/run';
import { GRADING_PROMPT, GRADING_SCHEMA, RETRY_MESSAGE, type GradeBatch } from '../src/lib/grading/request';
import { ProviderError, type CompleteRequest, type LLMProvider } from '../src/lib/providers/types';

const batch: GradeBatch = {
  uiLanguage: 'en',
  targetLanguage: null,
  level: null,
  items: [{ id: 'o1', kind: 'open', prompt: 'P', reference: 'R', rubric: ['a', 'b'], answer: 'A' }],
};
const GOOD = JSON.stringify({ results: [{ id: 'o1', notes: '', points: [1, 0], feedback: 'Ok.' }] });
const BAD = JSON.stringify({ results: [{ id: 'o1', notes: '', points: [1], feedback: 'Ok.' }] });

function fake(...replies: (string | Error)[]) {
  const complete = vi.fn(async (_req: CompleteRequest) => {
    const r = replies.shift();
    if (r === undefined) throw new Error('no more replies');
    if (r instanceof Error) throw r;
    return r;
  });
  const p: LLMProvider = { id: 'fake', complete };
  return { p, complete };
}

describe('gradeBatch', () => {
  test('sends system prompt, one user message, schema, temperature 0', async () => {
    const { p, complete } = fake(GOOD);
    await gradeBatch(p, batch);
    const req = complete.mock.calls[0][0];
    expect(req.system).toBe(GRADING_PROMPT);
    expect(req.messages).toEqual([{ role: 'user', content: JSON.stringify(batch) }]);
    expect(req.jsonSchema).toBe(GRADING_SCHEMA);
    expect(req.temperature).toBe(0);
  });

  test('valid first reply → results, one call', async () => {
    const { p, complete } = fake(GOOD);
    expect((await gradeBatch(p, batch)).get('o1')).toEqual({ points: [1, 0], feedback: 'Ok.' });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test('invalid then valid → retry in the same conversation', async () => {
    const { p, complete } = fake(BAD, GOOD);
    expect((await gradeBatch(p, batch)).get('o1')!.points).toEqual([1, 0]);
    const msgs = complete.mock.calls[1][0].messages;
    expect(msgs).toHaveLength(3);
    expect(msgs[1]).toEqual({ role: 'assistant', content: BAD });
    expect(msgs[2].role).toBe('user');
    expect(msgs[2].content).toMatch(/^Your reply could not be used:\n.*o1/);
    expect(msgs[2].content).toBe(RETRY_MESSAGE([msgs[2].content.split('\n')[1]]));
  });

  test('invalid twice → ProviderError invalid_reply', async () => {
    const { p, complete } = fake(BAD, 'nope');
    const e = await gradeBatch(p, batch).catch((x) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.kind).toBe('invalid_reply');
    expect(complete).toHaveBeenCalledTimes(2);
  });

  test('provider error passes through unchanged, no retry', async () => {
    const err = new ProviderError('rate_limit', 'x', 9);
    const { p, complete } = fake(err);
    await expect(gradeBatch(p, batch)).rejects.toBe(err);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test('provider error on the retry passes through', async () => {
    const { p } = fake(BAD, new ProviderError('timeout', 'x'));
    await expect(gradeBatch(p, batch)).rejects.toMatchObject({ kind: 'timeout' });
  });

  test('empty items → empty map, no call', async () => {
    const { p, complete } = fake();
    expect((await gradeBatch(p, { ...batch, items: [] })).size).toBe(0);
    expect(complete).not.toHaveBeenCalled();
  });
});
