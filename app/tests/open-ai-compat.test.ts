import { describe, expect, test, vi } from 'vitest';
import { canGradeText, createOpenAICompat, type CompatCaps } from '../src/lib/providers/openaiCompat';
import type { Sender, SendReply } from '../src/lib/providers/sender';
import { ProviderError } from '../src/lib/providers/types';

const SCHEMA = { type: 'object' };
const ok = (content: unknown): SendReply => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content } }] }) });

function setup(caps: Partial<CompatCaps> = {}, reply: SendReply = ok('{"results":[]}')) {
  const send = vi.fn<Sender>(async () => reply);
  const p = createOpenAICompat({
    providerId: 'gemini',
    model: 'gem-pro',
    caps: { json: 'schema', temperature: true, models: true, ...caps },
    send,
  });
  const body = () => JSON.parse(send.mock.calls[0][0].body!);
  return { p, send, body };
}

const req = { system: 'S', messages: [{ role: 'user' as const, content: 'U' }], jsonSchema: SCHEMA, temperature: 0 };

describe('complete', () => {
  test('POSTs /chat/completions with system first, model, temperature and strict schema', async () => {
    const { p, send, body } = setup();
    await p.complete(req);
    expect(send.mock.calls[0][0]).toMatchObject({ providerId: 'gemini', method: 'POST', path: '/chat/completions' });
    expect(body()).toEqual({
      model: 'gem-pro',
      messages: [
        { role: 'system', content: 'S' },
        { role: 'user', content: 'U' },
      ],
      temperature: 0,
      response_format: { type: 'json_schema', json_schema: { name: 'grading', strict: true, schema: SCHEMA } },
    });
  });

  test('json object mode', async () => {
    const { p, body } = setup({ json: 'object' });
    await p.complete(req);
    expect(body().response_format).toEqual({ type: 'json_object' });
  });

  test('no json and no temperature', async () => {
    const { p, body } = setup({ json: 'none', temperature: false });
    await p.complete(req);
    expect(body()).not.toHaveProperty('response_format');
    expect(body()).not.toHaveProperty('temperature');
  });

  test('no schema in the request → no response_format', async () => {
    const { p, body } = setup();
    await p.complete({ system: 'S', messages: [] });
    expect(body()).not.toHaveProperty('response_format');
    expect(body()).not.toHaveProperty('temperature');
  });

  test('returns choices[0].message.content', async () => {
    const { p } = setup({}, ok('{"results":[]}'));
    expect(await p.complete(req)).toBe('{"results":[]}');
  });

  test('joins content parts', async () => {
    const { p } = setup({}, ok([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]));
    expect(await p.complete(req)).toBe('ab');
  });

  test.each([
    ['refusal', { status: 200, body: JSON.stringify({ choices: [{ message: { content: null, refusal: 'no' } }] }) }],
    ['no choices', { status: 200, body: '{}' }],
    ['empty content', ok('')],
    ['not JSON', { status: 200, body: '<html>' }],
  ])('%s → invalid_reply', async (_, reply) => {
    const { p } = setup({}, reply);
    await expect(p.complete(req)).rejects.toMatchObject({ kind: 'invalid_reply' });
  });

  test('non-2xx → error kind from the status', async () => {
    const { p } = setup({}, { status: 401, body: '{}' });
    const e = await p.complete(req).catch((x) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.kind).toBe('bad_key');
  });

  test('retry-after is carried', async () => {
    const { p } = setup({}, { status: 429, body: '{}', retryAfterSec: 12 });
    await expect(p.complete(req)).rejects.toMatchObject({ kind: 'rate_limit', retryAfterSec: 12 });
  });

  test('sender rejection passes through', async () => {
    const send = vi.fn<Sender>(async () => {
      throw new ProviderError('network', 'x');
    });
    const p = createOpenAICompat({ providerId: 'a', model: 'm', caps: { json: 'none', temperature: true, models: true }, send });
    await expect(p.complete(req)).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('listModels', () => {
  test('reads data[].id, strips "models/", sorts, dedupes', async () => {
    const body = JSON.stringify({ data: [{ id: 'models/gem-b' }, { id: 'gem-a' }, { id: 'gem-b' }, { nope: 1 }] });
    const { p, send } = setup({}, { status: 200, body });
    expect(await p.listModels!()).toEqual(['gem-a', 'gem-b']);
    expect(send.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/models' });
    expect(send.mock.calls[0][0].body).toBeUndefined();
  });

  test('bad list → invalid_reply; error status → kind', async () => {
    await expect(setup({}, { status: 200, body: '{"x":1}' }).p.listModels!()).rejects.toMatchObject({ kind: 'invalid_reply' });
    await expect(setup({}, { status: 401, body: '' }).p.listModels!()).rejects.toMatchObject({ kind: 'bad_key' });
  });

  test('absent when caps.models is false', () => {
    expect(setup({ models: false }).p.listModels).toBeUndefined();
  });

  test('canGradeText drops non-text models by name', () => {
    for (const id of ['gemini-embedding-001', 'text-embedding-3-large', 'gpt-4o-mini-tts', 'gpt-4o-audio-preview',
      'gemini-2.5-flash-native-audio', 'gpt-realtime', 'gemini-live-2.5-flash', 'gpt-4o-transcribe', 'whisper-1',
      'gemini-2.5-flash-image', 'imagen-4.0-generate-001', 'gpt-image-1', 'dall-e-3', 'veo-3.0-generate-001',
      'sora-2', 'lyria-realtime-exp', 'omni-moderation-latest', 'aqa', 'GPT-4o-Mini-TTS']) {
      expect(canGradeText(id), id).toBe(false);
    }
    for (const id of ['gemini-4-neon', 'gemini-4-flash-lite', 'gpt-6.2-astra', 'gpt-oss-120b', 'o3-deep-research',
      'claude-opus-5-5', 'anthropic/claude-opus-5.5', 'deepseek-v4-pro', 'mistral-large-latest', 'kimi-k3.1-pro']) {
      expect(canGradeText(id), id).toBe(true);
    }
  });

  test('listModels leaves out models that cannot grade text', async () => {
    const body = JSON.stringify({ data: [{ id: 'models/gemini-embedding-001' }, { id: 'models/gemini-4-neon' }, { id: 'veo-3.0-generate-001' }] });
    expect(await setup({}, { status: 200, body }).p.listModels!()).toEqual(['gemini-4-neon']);
  });
});
