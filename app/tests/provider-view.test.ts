// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ProviderView from '../src/lib/panel/ProviderView.svelte';
import type { ProviderApi } from '../src/lib/panel/providerApi';
import type { Preset } from '../src/lib/providers/presets';
import { DEFAULT_SETTINGS, type Settings } from '../src/lib/settings';

const NOTE = "The list is only a help: check the provider's docs to make sure the model handles text and suits grading.";

const TOP_NOTE =
  "Moyu grades with the model you choose. It's tuned for top models (for example Claude Opus, GPT-6, Gemini Pro); smaller or local models may grade unfairly.";

const presets: Preset[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://g.example/v1',
    json: 'schema',
    temperature: false,
    models: true,
    keyUrl: 'https://g.example/keys',
    modelsUrl: 'https://g.example/models',
    freeTier: 'Free tier with daily limits.',
    dataNotice: 'Gemini free tier may train on prompts.',
  },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://o.example/v1', json: 'schema', temperature: false, models: false },
  { id: 'custom', name: 'Custom URL', baseUrl: null, json: 'none', temperature: true, models: true },
];

type Status = { baseUrl: string; keySaved: boolean } | null;

function setup(settings: Partial<Settings> = {}, statuses: Record<string, Status> = {}) {
  const st = { ...statuses };
  const api = {
    status: vi.fn(async (id: string) => st[id] ?? null),
    save: vi.fn(async (id: string, baseUrl: string, _h: string | null, key: string | null) => {
      const keySaved = key !== null ? key !== '' : (st[id]?.keySaved ?? false) && st[id]?.baseUrl === baseUrl;
      st[id] = { baseUrl, keySaved };
      return { keySaved };
    }),
    forget: vi.fn(async (id: string) => {
      st[id] = null;
    }),
    setConfig: vi.fn(async () => {}),
    setNoticeSeen: vi.fn(async () => {}),
    rememberModel: vi.fn(async () => {}),
    rememberPreset: vi.fn(async () => {}),
    listModels: vi.fn(async () => ['m-a', 'm-b']),
    test: vi.fn(async () => ({ ok: true as const })),
    openUrl: vi.fn(async () => {}),
  } satisfies ProviderApi;
  render(ProviderView, { props: { presets, settings: { ...DEFAULT_SETTINGS, ...settings }, api } });
  return { api, user: userEvent.setup() };
}

const savedGemini = { provider: { kind: 'api' as const, presetId: 'gemini', model: 'gem-top' }, providerNoticeSeen: true };

describe('ProviderView', () => {
  test('shows the top-model note always', async () => {
    const { user } = setup();
    expect(screen.getByText(TOP_NOTE)).toBeTruthy();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect(screen.getByText(TOP_NOTE)).toBeTruthy();
  });

  test('API key + Gemini shows its notes; Get a key opens the key page', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect(screen.getByText('Gemini free tier may train on prompts.')).toBeTruthy();
    expect(screen.getByText('Free tier with daily limits.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Get a key' }));
    expect(api.openUrl).toHaveBeenCalledWith('https://g.example/keys');
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    expect(screen.queryByText('Gemini free tier may train on prompts.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get a key' })).toBeNull();
  });

  test('first Save shows the notice; Cancel saves nothing', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await user.type(screen.getByLabelText('Model'), 'gem-top');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/sends them to Google Gemini for grading/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.save).not.toHaveBeenCalled();
    expect(api.setConfig).not.toHaveBeenCalled();
    expect(screen.queryByText(/sends them to Google Gemini/)).toBeNull();
  });

  test('OK, save stores key, notice flag and config; the key field empties', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await user.type(screen.getByLabelText('Model'), 'gem-top');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'OK, save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith({ kind: 'api', presetId: 'gemini', model: 'gem-top' }));
    expect(api.save).toHaveBeenCalledWith('gemini', 'https://g.example/v1', null, 'k1');
    expect(api.setNoticeSeen).toHaveBeenCalledOnce();
    expect(await screen.findByText('Key saved')).toBeTruthy();
    for (const input of document.querySelectorAll('input')) expect(input.value).not.toBe('k1');
  });

  test('later saves skip the notice', async () => {
    const { api, user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await user.type(screen.getByLabelText('Model'), 'gem-top');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'OK, save' })).toBeNull();
    expect(api.setNoticeSeen).not.toHaveBeenCalled();
  });

  test('a saved key shows "Key saved" and Replace; Save without retyping sends key null', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    expect(await screen.findByText('Key saved')).toBeTruthy();
    expect(screen.queryByLabelText('API key', { selector: 'input[type=password]' })).toBeNull();
    await user.clear(screen.getByLabelText('Model'));
    await user.type(screen.getByLabelText('Model'), 'gem-other');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('gemini', 'https://g.example/v1', null, null));
    expect(api.setConfig).toHaveBeenCalledWith({ kind: 'api', presetId: 'gemini', model: 'gem-other' });
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByLabelText('API key', { selector: 'input[type=password]' })).toBeTruthy();
  });

  test('custom URL: base URL is sent; a refused URL shows why', async () => {
    const { api, user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.selectOptions(screen.getByLabelText('Service'), 'custom');
    await user.type(screen.getByLabelText('Base URL'), 'http://evil.example/v1');
    await user.type(screen.getByLabelText('Model'), 'llama');
    api.save.mockRejectedValueOnce('bad_url');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/That URL can't be used/)).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith('custom', 'http://evil.example/v1', null, null);
    expect(api.setConfig).not.toHaveBeenCalled();
  });

  test('no model → no save', async () => {
    const { api, user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.clear(screen.getByLabelText('Model'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  test("switching preset loads that preset's own key state", async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    expect(await screen.findByText('Key saved')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    await waitFor(() => expect(api.status).toHaveBeenCalledWith('openai'));
    expect(screen.queryByText('Key saved')).toBeNull();
    expect(screen.getByLabelText('API key', { selector: 'input[type=password]' })).toBeTruthy();
    expect((screen.getByLabelText('Model') as HTMLInputElement).value).toBe('');
    await user.selectOptions(screen.getByLabelText('Service'), 'gemini');
    expect(await screen.findByText('Key saved')).toBeTruthy();
  });

  test('Test connection is disabled while the form has unsaved changes', async () => {
    const { user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    const testBtn = await screen.findByRole('button', { name: 'Test connection' });
    await waitFor(() => expect((testBtn as HTMLButtonElement).disabled).toBe(false));
    await user.type(screen.getByLabelText('Model'), 'x');
    expect((testBtn as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect((testBtn as HTMLButtonElement).disabled).toBe(false));
  });

  test('Test connection: Testing…, then Works, then a failure in plain words; usable after a rejection', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    const testBtn = (await screen.findByRole('button', { name: 'Test connection' })) as HTMLButtonElement;
    let finish!: (v: { ok: true }) => void;
    api.test.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await user.click(testBtn);
    expect(screen.getByText('Testing…')).toBeTruthy();
    expect(testBtn.disabled).toBe(true);
    finish({ ok: true });
    expect(await screen.findByText('Works: the sample was graded.')).toBeTruthy();
    expect(api.test).toHaveBeenCalledWith({ kind: 'api', presetId: 'gemini', model: 'gem-top' });

    api.test.mockResolvedValueOnce({ ok: false, kind: 'bad_key' } as never);
    await user.click(testBtn);
    expect(await screen.findByText("Didn't work: the key was refused")).toBeTruthy();

    api.test.mockRejectedValueOnce(new Error('boom'));
    await user.click(testBtn);
    expect(await screen.findByText("Didn't work: no network connection")).toBeTruthy();
    expect(testBtn.disabled).toBe(false);
  });

  test('List models fills the model choices', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await user.click(await screen.findByRole('button', { name: 'List models' }));
    await waitFor(() => expect(document.querySelectorAll('datalist option').length).toBe(2));
    expect([...document.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value)).toEqual(['m-a', 'm-b']);
    expect(api.listModels).toHaveBeenCalledWith({ kind: 'api', presetId: 'gemini', model: 'gem-top' });
  });

  test('no List models for a preset without a models list', async () => {
    const { user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    expect(screen.queryByRole('button', { name: 'List models' })).toBeNull();
  });

  test('a fresh service shows an empty model with the placeholder', async () => {
    const { user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    const m = screen.getByLabelText('Model') as HTMLInputElement;
    expect(m.value).toBe('');
    expect(m.placeholder).toBe('Pick from the list or type a model name');
  });

  test('Save remembers the model; None → Save → API brings it back', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await screen.findByText('Key saved');
    await user.clear(screen.getByLabelText('Model'));
    await user.type(screen.getByLabelText('Model'), 'gemini-4-neon');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.rememberModel).toHaveBeenCalledWith('gemini', 'gemini-4-neon'));
    await user.click(screen.getByLabelText('None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenLastCalledWith(null));
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    await user.selectOptions(screen.getByLabelText('Service'), 'gemini');
    expect((screen.getByLabelText('Model') as HTMLInputElement).value).toBe('gemini-4-neon');
  });

  test('remembered models stay with their own service', async () => {
    const { user } = setup({
      provider: { kind: 'api', presetId: 'openai', model: 'o-x' },
      providerModels: { gemini: 'gem-y', openai: 'o-old' },
      providerNoticeSeen: true,
    });
    const model = () => (screen.getByLabelText('Model') as HTMLInputElement).value;
    expect(model()).toBe('o-x');
    await user.selectOptions(screen.getByLabelText('Service'), 'gemini');
    expect(model()).toBe('gem-y');
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    expect(model()).toBe('o-x');
  });

  test('a remembered model shows after a restart with no provider', async () => {
    const { user } = setup({ providerModels: { gemini: 'gem-y' } });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect((screen.getByLabelText('Model') as HTMLInputElement).value).toBe('gem-y');
  });

  test('the note shows for every service; Model docs opens the page', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect(screen.getByText(NOTE)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Model docs' }));
    expect(api.openUrl).toHaveBeenCalledWith('https://g.example/models');
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Model docs' })).toBeNull();
  });

  test('empty model + typed key saves the key only, then List models works', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Key saved. Now pick a model.')).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith('gemini', 'https://g.example/v1', null, 'k1');
    expect(api.setConfig).not.toHaveBeenCalled();
    expect(api.setNoticeSeen).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'OK, save' })).toBeNull();
    expect((screen.getByRole('button', { name: 'List models' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Test connection' }) as HTMLButtonElement).disabled).toBe(true);
  });

  test('after a key-only save, a model + Save shows the notice, then connects and remembers', async () => {
    const { api, user } = setup();
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Key saved. Now pick a model.');
    await user.type(screen.getByLabelText('Model'), 'gem-a');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'OK, save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith({ kind: 'api', presetId: 'gemini', model: 'gem-a' }));
    await waitFor(() => expect(api.rememberModel).toHaveBeenCalledWith('gemini', 'gem-a'));
    expect(api.setNoticeSeen).toHaveBeenCalledOnce();
    expect(api.save).toHaveBeenLastCalledWith('gemini', 'https://g.example/v1', null, null);
  });

  test('custom URL, no key, no model: saves the URL only', async () => {
    const { api, user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await user.selectOptions(screen.getByLabelText('Service'), 'custom');
    await user.type(screen.getByLabelText('Base URL'), 'https://local.example/v1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('URL saved. Now pick a model.')).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith('custom', 'https://local.example/v1', null, null);
    expect(api.setConfig).not.toHaveBeenCalled();
  });

  test('a connected service with its model cleared and no new key: nothing saved', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await screen.findByText('Key saved');
    await user.clear(screen.getByLabelText('Model'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
    expect(api.setConfig).not.toHaveBeenCalled();
  });

  test('reopening after a key-only save: empty model, Key saved, List models enabled', async () => {
    const { user } = setup({ providerNoticeSeen: true }, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect((screen.getByLabelText('Model') as HTMLInputElement).value).toBe('');
    expect(await screen.findByText('Key saved')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'List models' }) as HTMLButtonElement).disabled).toBe(false);
  });

  test('a connected custom URL with its model cleared: nothing saved, even with a new URL', async () => {
    const savedCustom = { provider: { kind: 'api' as const, presetId: 'custom', model: 'llama' }, providerNoticeSeen: true };
    const { api, user } = setup(savedCustom, { custom: { baseUrl: 'https://a.example/v1', keySaved: true } });
    await screen.findByText('Key saved');
    await user.clear(screen.getByLabelText('Model'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    const url = screen.getByLabelText('Base URL');
    await user.clear(url);
    await user.type(url, 'https://b.example/v1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
    expect(api.setConfig).not.toHaveBeenCalled();
  });

  test('a connected service with a new key but the model cleared: nothing saved', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await user.click(await screen.findByRole('button', { name: 'Replace' }));
    await user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k2');
    await user.clear(screen.getByLabelText('Model'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  test('an unconnected custom URL already saved, model empty, URL unchanged: nothing to save', async () => {
    const { api, user } = setup({ providerNoticeSeen: true, providerPreset: 'custom' }, { custom: { baseUrl: 'https://a.example/v1', keySaved: false } });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await waitFor(() => expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('https://a.example/v1'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Pick a model first.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  test('saves remember the service; the panel reopens on it', async () => {
    const first = setup();
    await first.user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    await first.user.selectOptions(screen.getByLabelText('Service'), 'openai');
    await first.user.type(screen.getByLabelText('API key', { selector: 'input[type=password]' }), 'k1');
    await first.user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Key saved. Now pick a model.');
    expect(first.api.rememberPreset).toHaveBeenCalledWith('openai');
    cleanup();
    const { user } = setup({ providerPreset: 'openai' }, { openai: { baseUrl: 'https://o.example/v1', keySaved: true } });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    expect((screen.getByLabelText('Service') as HTMLSelectElement).value).toBe('openai');
    expect(await screen.findByText('Key saved')).toBeTruthy();
  });

  test('Forget key deletes it and shows the key field again', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await user.click(await screen.findByRole('button', { name: 'Forget key' }));
    expect(api.forget).toHaveBeenCalledWith('gemini');
    expect(await screen.findByLabelText('API key', { selector: 'input[type=password]' })).toBeTruthy();
    expect(screen.queryByText('Key saved')).toBeNull();
  });

  test('None + Save → config null, keys kept', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await user.click(screen.getByLabelText('None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledWith(null));
    expect(api.forget).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull();
  });

  test('the service cannot change while a save is running', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    await screen.findByText('Key saved');
    let finish!: (v: { keySaved: boolean }) => void;
    api.save.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const select = screen.getByLabelText('Service') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    finish({ keySaved: true });
    await waitFor(() => expect(select.disabled).toBe(false));
  });

  test('after Forget key, Test connection is disabled', async () => {
    const { user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    const testBtn = (await screen.findByRole('button', { name: 'Test connection' })) as HTMLButtonElement;
    await waitFor(() => expect(testBtn.disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Forget key' }));
    await screen.findByLabelText('API key', { selector: 'input[type=password]' });
    expect(testBtn.disabled).toBe(true);
  });

  test('a custom URL without a key can still be tested', async () => {
    const savedCustom = { provider: { kind: 'api' as const, presetId: 'custom', model: 'llama' }, providerNoticeSeen: true };
    setup(savedCustom, { custom: { baseUrl: 'http://127.0.0.1:9/v1', keySaved: false } });
    const testBtn = (await screen.findByRole('button', { name: 'Test connection' })) as HTMLButtonElement;
    await waitFor(() => expect(testBtn.disabled).toBe(false));
  });

  test('a Test result that arrives after switching service is dropped', async () => {
    const { api, user } = setup(savedGemini, { gemini: { baseUrl: 'https://g.example/v1', keySaved: true } });
    const testBtn = (await screen.findByRole('button', { name: 'Test connection' })) as HTMLButtonElement;
    await waitFor(() => expect(testBtn.disabled).toBe(false));
    let finish!: (v: { ok: true }) => void;
    api.test.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await user.click(testBtn);
    await user.selectOptions(screen.getByLabelText('Service'), 'openai');
    finish({ ok: true });
    await waitFor(() => expect(api.status).toHaveBeenCalledWith('openai'));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Works: the sample was graded.')).toBeNull();
  });

  test('a late status answer does not overwrite a typed custom URL', async () => {
    const { api, user } = setup({ providerNoticeSeen: true });
    await user.click(screen.getByLabelText('API key', { selector: 'input[type=radio]' }));
    let answer!: (v: Status) => void;
    api.status.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await user.selectOptions(screen.getByLabelText('Service'), 'custom');
    await user.type(screen.getByLabelText('Base URL'), 'https://new.example/v1');
    answer({ baseUrl: 'https://old.example/v1', keySaved: true });
    await screen.findByText('Key saved');
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('https://new.example/v1');
  });

  test('saving a new custom URL says the key was removed', async () => {
    const savedCustom = { provider: { kind: 'api' as const, presetId: 'custom', model: 'llama' }, providerNoticeSeen: true };
    const { api, user } = setup(savedCustom, { custom: { baseUrl: 'https://a.example/v1', keySaved: true } });
    await screen.findByText('Key saved');
    const url = screen.getByLabelText('Base URL');
    await user.clear(url);
    await user.type(url, 'https://b.example/v1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('custom', 'https://b.example/v1', null, null));
    expect(await screen.findByText('Saved. The key was removed because the URL changed.')).toBeTruthy();
  });
});
