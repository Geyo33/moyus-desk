import { describe, expect, test, vi } from 'vitest';
import { providerFor } from '../src/lib/providers/registry';
import { createSiwc, kindFromSiwc, siwcApi, type SiwcCall } from '../src/lib/providers/siwc';
import { ProviderError } from '../src/lib/providers/types';

function fakeCall(reply: (cmd: string, args?: Record<string, unknown>) => unknown) {
  const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
  const call = (async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    return reply(cmd, args);
  }) as SiwcCall;
  return { call, calls };
}

describe('Sign in with ChatGPT adapter', () => {
  test('complete sends instructions and input, no temperature or schema', async () => {
    const { call, calls } = fakeCall(() => '{"results":[]}');
    const p = createSiwc('gpt-6.2-sol', call);
    expect(p.id).toBe('siwc');
    const text = await p.complete({
      system: 'grade this',
      messages: [{ role: 'user', content: 'batch' }],
      jsonSchema: { type: 'object' },
      temperature: 0,
    });
    expect(text).toBe('{"results":[]}');
    expect(calls).toEqual([
      { cmd: 'siwc_complete', args: { model: 'gpt-6.2-sol', instructions: 'grade this', input: [{ role: 'user', content: 'batch' }] } },
    ]);
  });

  test('listModels asks Rust for the account list', async () => {
    const { call, calls } = fakeCall(() => ['gpt-6.2-sol', 'gpt-6.2-astra']);
    expect(await createSiwc('m', call).listModels!()).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra']);
    expect(calls[0].cmd).toBe('siwc_models');
  });

  test('rejections map to kinds', async () => {
    const reject = (e: unknown) => createSiwc('m', (async () => Promise.reject(e)) as SiwcCall).complete({ system: 's', messages: [] });
    await expect(reject({ kind: 'usage_limit' })).rejects.toMatchObject({ kind: 'usage_limit' });
    await expect(reject({ kind: 'signed_out' })).rejects.toBeInstanceOf(ProviderError);
    await expect(reject({ kind: 'rate_limit', retryAfterSec: 30 })).rejects.toMatchObject({ kind: 'rate_limit', retryAfterSec: 30 });
    await expect(reject({ kind: 'weird' })).rejects.toMatchObject({ kind: 'bad_request' });
    await expect(reject('a string')).rejects.toMatchObject({ kind: 'bad_request' });
    expect(kindFromSiwc('keychain')).toBe('bad_request');
    expect(kindFromSiwc('timeout')).toBe('timeout');
  });

  test('signIn maps kinds', async () => {
    expect(await siwcApi(fakeCall(() => null).call).signIn()).toEqual({ ok: true });
    const failing = (kind: string) => siwcApi((async () => Promise.reject({ kind })) as SiwcCall).signIn();
    expect(await failing('not_eligible')).toEqual({ ok: false, kind: 'not_eligible' });
    expect(await failing('cancelled')).toEqual({ ok: false, kind: 'cancelled' });
    expect(await failing('port')).toEqual({ ok: false, kind: 'failed' });
    expect(await failing('keychain')).toEqual({ ok: false, kind: 'failed' });
  });

  test('status, cancel, sign-out and models go to their commands', async () => {
    const { call, calls } = fakeCall((cmd) => (cmd === 'siwc_status' ? 'signed_in' : cmd === 'siwc_models' ? ['a'] : null));
    const api = siwcApi(call);
    expect(await api.status()).toBe('signed_in');
    await api.cancel();
    await api.signOut();
    expect(await api.listModels()).toEqual(['a']);
    expect(calls.map((c) => c.cmd)).toEqual(['siwc_status', 'siwc_cancel', 'siwc_sign_out', 'siwc_models']);
    const broken = siwcApi((async () => Promise.reject('x')) as SiwcCall);
    expect(await broken.status()).toBe('signed_out');
    await expect(broken.listModels()).rejects.toBeInstanceOf(ProviderError);
  });
});

test('registry: a siwc config gives the Sign in with ChatGPT provider', () => {
  const p = providerFor({ kind: 'siwc', model: 'm' }, [], vi.fn());
  expect(p?.id).toBe('siwc');
  expect(typeof p?.listModels).toBe('function');
});
