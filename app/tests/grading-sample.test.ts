import { expect, test, vi } from 'vitest';
import { SAMPLE_BATCH, testConnection } from '../src/lib/grading/sample';
import { ProviderError, type LLMProvider } from '../src/lib/providers/types';

const provider = (...replies: (string | Error)[]): LLMProvider => ({
  id: 'fake',
  complete: vi.fn(async () => {
    const r = replies.shift()!;
    if (r instanceof Error) throw r;
    return r;
  }),
});
const GOOD = JSON.stringify({ results: [{ id: 'sample-1', notes: '', points: [1, 1], feedback: 'Well done.' }] });

test('sample is one open item with two rubric points, no target language', () => {
  expect(SAMPLE_BATCH.items).toHaveLength(1);
  const [item] = SAMPLE_BATCH.items;
  expect(item.kind).toBe('open');
  expect(item.kind === 'open' && item.rubric.length).toBe(2);
  expect(item.id).toBe('sample-1');
  expect(SAMPLE_BATCH).toMatchObject({ uiLanguage: 'en', targetLanguage: null, level: null });
});

test('ok when the reply passes the checks', async () => {
  expect(await testConnection(provider(GOOD))).toEqual({ ok: true });
});

test('kind of the failure otherwise', async () => {
  expect(await testConnection(provider(new ProviderError('bad_key', 'x')))).toEqual({ ok: false, kind: 'bad_key' });
  expect(await testConnection(provider('nope', 'still nope'))).toEqual({ ok: false, kind: 'invalid_reply' });
});

test('a non-ProviderError throw → network', async () => {
  expect(await testConnection(provider(new TypeError('fetch failed')))).toEqual({ ok: false, kind: 'network' });
});
