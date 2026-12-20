// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ProviderView from '../src/lib/panel/ProviderView.svelte';
import type { ProviderApi } from '../src/lib/panel/providerApi';
import type { Preset } from '../src/lib/providers/presets';
import type { SignInResult, SiwcApi } from '../src/lib/providers/siwc';
import { providerError } from '../src/lib/providers/errors';
import { DEFAULT_SETTINGS, type Settings } from '../src/lib/settings';

const presets: Preset[] = [{ id: 'gemini', name: 'Google Gemini', baseUrl: 'https://g.example/v1', json: 'schema', temperature: false, models: true }];

const PLAN = 'Sign in with ChatGPT needs a Plus or Pro plan.';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(settings: Partial<Settings> = {}, start: 'signed_in' | 'signed_out' = 'signed_out') {
  let state = start;
  let pending = deferred<SignInResult>();
  const siwc = {
    status: vi.fn(async () => state),
    signIn: vi.fn(async () => {
      const r = await pending.promise;
      if (r.ok) state = 'signed_in';
      pending = deferred<SignInResult>();
      return r;
    }),
    cancel: vi.fn(async () => {}),
    signOut: vi.fn(async () => {
      state = 'signed_out';
    }),
    listModels: vi.fn(async () => ['gpt-6.2-sol', 'gpt-6.2-astra']),
  } satisfies SiwcApi;
  const api = {
    status: vi.fn(async () => null),
    save: vi.fn(async () => ({ keySaved: true })),
    forget: vi.fn(async () => {}),
    setConfig: vi.fn(async () => {}),
    setNoticeSeen: vi.fn(async () => {}),
    rememberModel: vi.fn(async () => {}),
    rememberPreset: vi.fn(async () => {}),
    listModels: vi.fn(async () => []),
    test: vi.fn(async () => ({ ok: true as const })),
    openUrl: vi.fn(async () => {}),
    siwc,
  } satisfies ProviderApi;
  render(ProviderView, { props: { presets, settings: { ...DEFAULT_SETTINGS, ...settings }, api } });
  return { api, siwc, user: userEvent.setup(), finish: (r: SignInResult) => pending.resolve(r) };
}

const radio = () => screen.getByLabelText('Sign in with ChatGPT', { selector: 'input[type=radio]' });
const signInButton = () => screen.findByRole('button', { name: 'Sign in with ChatGPT' });
const connected = { provider: { kind: 'siwc' as const, model: 'gpt-6.2-astra' }, providerNoticeSeen: true };

afterEach(cleanup);

describe('Provider view: Sign in with ChatGPT', () => {
  test('signed out → Sign in → waiting → signed in, first model selected', async () => {
    const { siwc, user, finish } = setup();
    await user.click(radio());
    expect(screen.getByText(/Needs a ChatGPT Plus or Pro plan/)).toBeTruthy();
    await user.click(await signInButton());
    expect(await screen.findByText('Finish signing in in your browser…')).toBeTruthy();
    finish({ ok: true });
    expect(await screen.findByText('Signed in with ChatGPT')).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gpt-6.2-sol'));
    expect(siwc.signIn).toHaveBeenCalledOnce();
  });

  test('signing in again with a saved siwc config re-saves it, so waiting exams retry', async () => {
    const { api, user, finish } = setup(connected, 'signed_out');
    await user.click(await signInButton());
    finish({ ok: true });
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith({ kind: 'siwc', model: 'gpt-6.2-astra' }));
    expect(await screen.findByText('Signed in with ChatGPT')).toBeTruthy();
  });

  test('switching to API key while waiting cancels the sign-in; a late success saves nothing', async () => {
    const { api, siwc, user, finish } = setup(connected, 'signed_out');
    await user.click(await signInButton());
    await screen.findByRole('button', { name: 'Cancel' });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect(siwc.cancel).toHaveBeenCalledOnce();
    finish({ ok: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(api.setConfig).not.toHaveBeenCalled();
    expect(siwc.listModels).not.toHaveBeenCalled();
  });

  test('cancel while waiting returns to signed out', async () => {
    const { siwc, user, finish } = setup();
    await user.click(radio());
    await user.click(await signInButton());
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(siwc.cancel).toHaveBeenCalledOnce();
    finish({ ok: false, kind: 'cancelled' });
    expect(await signInButton()).toBeTruthy();
    expect(screen.queryByText(/didn't complete|cancelled or refused/)).toBeNull();
  });

  test('not eligible shows the plan message; Try again signs in again; Use an API key switches', async () => {
    const { siwc, user, finish } = setup();
    await user.click(radio());
    await user.click(await signInButton());
    finish({ ok: false, kind: 'not_eligible' });
    expect(await screen.findByText(PLAN)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(siwc.signIn).toHaveBeenCalledTimes(2);
    finish({ ok: false, kind: 'not_eligible' });
    expect(await screen.findByText(PLAN)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Use an API key' }));
    expect(screen.getByLabelText('Service')).toBeTruthy();
    expect(screen.queryByText(PLAN)).toBeNull();
  });

  test('not eligible: Continue without picks None', async () => {
    const { user, finish } = setup();
    await user.click(radio());
    await user.click(await signInButton());
    finish({ ok: false, kind: 'not_eligible' });
    await user.click(await screen.findByRole('button', { name: 'Continue without' }));
    expect((screen.getByLabelText('None') as HTMLInputElement).checked).toBe(true);
  });

  test('a refused sign-in says so', async () => {
    const { user, finish } = setup();
    await user.click(radio());
    await user.click(await signInButton());
    finish({ ok: false, kind: 'denied' });
    expect(await screen.findByText('Sign-in was cancelled or refused.')).toBeTruthy();
    expect(await signInButton()).toBeTruthy();
  });

  test('first Save shows the notice naming OpenAI; OK saves {kind: siwc, model} and remembers it', async () => {
    const { api, user } = setup({}, 'signed_in');
    await user.click(radio());
    await screen.findByText('Signed in with ChatGPT');
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gpt-6.2-sol'));
    await user.selectOptions(screen.getByLabelText('Model'), 'gpt-6.2-astra');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/sends them to OpenAI \(your ChatGPT plan\) for grading/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'OK, save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith({ kind: 'siwc', model: 'gpt-6.2-astra' }));
    expect(api.setNoticeSeen).toHaveBeenCalledOnce();
    expect(api.rememberModel).toHaveBeenCalledWith('siwc', 'gpt-6.2-astra');
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  test('remembered siwc model is preselected when listed', async () => {
    const { user } = setup({ providerModels: { siwc: 'gpt-6.2-astra' } }, 'signed_in');
    await user.click(radio());
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gpt-6.2-astra'));
  });

  test('Test connection runs on the saved siwc config', async () => {
    const { api, user } = setup(connected, 'signed_in');
    expect((radio() as HTMLInputElement).checked).toBe(true);
    await waitFor(() => expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe('gpt-6.2-astra'));
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(api.test).toHaveBeenCalledWith({ kind: 'siwc', model: 'gpt-6.2-astra' });
    expect(await screen.findByText('Works: the sample was graded.')).toBeTruthy();
  });

  test('Sign out clears a connected siwc config', async () => {
    const { api, siwc, user } = setup(connected, 'signed_in');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(siwc.signOut).toHaveBeenCalledOnce();
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith(null));
    expect(await screen.findByText('Signed out.')).toBeTruthy();
    expect(await signInButton()).toBeTruthy();
  });

  test('listModels signed_out → signed-out state', async () => {
    const { siwc, user } = setup({}, 'signed_in');
    siwc.listModels.mockRejectedValueOnce(providerError('signed_out'));
    await user.click(radio());
    expect(await signInButton()).toBeTruthy();
  });

  test('no SIWC choice when the API has no siwc part', async () => {
    const { api } = setup();
    cleanup();
    const { siwc: _, ...plain } = api;
    render(ProviderView, { props: { presets, settings: DEFAULT_SETTINGS, api: plain } });
    expect(screen.queryByLabelText('Sign in with ChatGPT', { selector: 'input[type=radio]' })).toBeNull();
    expect(screen.getByLabelText('API key', { selector: 'input[type=radio]' })).toBeTruthy();
  });
});
