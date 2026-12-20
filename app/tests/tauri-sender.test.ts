import { beforeEach, describe, expect, test, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

const { kindFromRust, tauriSender } = await import('../src/lib/providers/tauriSender');
const { ProviderError } = await import('../src/lib/providers/types');

describe('kindFromRust', () => {
  test.each([
    ['not_configured', 'not_configured'],
    ['network', 'network'],
    ['timeout', 'timeout'],
    ['too_large', 'invalid_reply'],
    ['bad_url', 'bad_request'],
    ['keychain', 'bad_request'],
    ['something_new', 'bad_request'],
    [undefined, 'bad_request'],
    [42, 'bad_request'],
  ])('%s → %s', (rust, kind) => {
    expect(kindFromRust(rust)).toBe(kind);
  });
});

describe('tauriSender', () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  test('passes the request on and returns the reply', async () => {
    invoke.mockResolvedValue({ status: 200, body: '{}', retryAfterSec: null });
    const r = await tauriSender({ providerId: 'p', method: 'POST', path: '/chat/completions', body: 'x' });
    expect(invoke).toHaveBeenCalledWith('provider_send', { id: 'p', method: 'POST', path: '/chat/completions', body: 'x' });
    expect(r).toEqual({ status: 200, body: '{}', retryAfterSec: undefined });
  });

  test('keeps retry-after and sends a missing body as null', async () => {
    invoke.mockResolvedValue({ status: 429, body: '', retryAfterSec: 30 });
    const r = await tauriSender({ providerId: 'p', method: 'GET', path: '/models' });
    expect(invoke.mock.calls[0][1]).toMatchObject({ body: null });
    expect(r.retryAfterSec).toBe(30);
  });

  test.each([
    [{ kind: 'timeout', message: 'slow' }, 'timeout'],
    [{ kind: 'too_large' }, 'invalid_reply'],
    ['a plain string', 'bad_request'],
    [null, 'bad_request'],
  ])('a rejected invoke %j becomes a ProviderError %s', async (err, kind) => {
    invoke.mockRejectedValue(err);
    const e = await tauriSender({ providerId: 'p', method: 'GET', path: '/models' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect((e as InstanceType<typeof ProviderError>).kind).toBe(kind);
  });
});
