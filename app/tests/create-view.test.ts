// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import CreateView from '../src/lib/panel/CreateView.svelte';
import type { CreateApi } from '../src/lib/panel/createApi';
import type { PendingCreate, SavedForm } from '../src/lib/settings';

const NO_PROVIDER_NOTE =
  'Written answers need AI grading. Until you set it up, Moyu skips them.';
const PROVIDER_NOTE = 'Your written answers are sent to your AI service for grading.';

const INTRO =
  'An AI chat (Claude, ChatGPT…) writes the topic for you. Moyu gives you the instructions to paste there, then you bring its answer back here. A free account is enough.';
const STEPS = [
  'If the chat has a "thinking" or "reasoning" mode, turn it on. It makes fewer mistakes.',
  "Click in the chat box, press Ctrl+V and send. It's a long text in English: that's normal, you don't need to read it.",
  'If it asks you a question first, answer it in the chat.',
  'Wait until it finishes. A long answer with a block of code is what you want. Copy the whole answer.',
  'Come back here, click "Go to import" and paste it. Moyu checks it for you.',
  'If it ends with Say "next"…, type next in the chat, then paste the new answer too.',
];
const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent);

function setup(o: { saved?: SavedForm | null; hasProvider?: boolean; copyFails?: boolean; openFails?: boolean; pending?: PendingCreate | null; clearFails?: boolean } = {}) {
  const calls: string[] = [];
  const api = {
    copy: vi.fn(async (_t: string) => {
      calls.push('copy');
      if (o.copyFails) throw new Error('no clipboard');
    }),
    openUrl: vi.fn(async (_u: string) => {
      calls.push('openUrl');
      if (o.openFails) throw new Error('no browser');
    }),
    saveForm: vi.fn(async (_f: SavedForm) => void calls.push('saveForm')),
    savePending: vi.fn(async (_p: PendingCreate) => void calls.push('savePending')),
    openImport: vi.fn(async () => {}),
    openLibrary: vi.fn(async () => {}),
    clearPending: vi.fn(async () => {
      calls.push('clearPending');
      if (o.clearFails) throw new Error('db busy');
    }),
  } satisfies CreateApi;
  render(CreateView, { props: { saved: o.saved ?? null, pending: o.pending ?? null, hasProvider: o.hasProvider ?? false, api } });
  return { api, calls, user: userEvent.setup() };
}

const mainButton = () => screen.getByRole('button', { name: /^Copy instructions & open/ });

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Subject'), 'French conditional');
  await user.type(screen.getByLabelText('Level'), 'B1');
}

describe('CreateView', () => {
  test('the form says how it works; the steps screen no longer does', async () => {
    const { user } = setup();
    expect(screen.getByText(INTRO)).toBeTruthy();
    await fillRequired(user);
    await user.click(mainButton());
    await screen.findByText('Instructions copied');
    expect(screen.queryByText(INTRO)).toBeNull();
  });

  test('starts from defaults; main button waits for the required fields', async () => {
    const { user } = setup();
    expect((screen.getByLabelText('Explain in') as HTMLInputElement).value).toBe('English');
    expect(screen.getByText('20 exercises · pass 70% · no written answers')).toBeTruthy();
    expect((screen.getByLabelText("I'll add my own files (course, notes…)") as HTMLInputElement).checked).toBe(false);
    expect((mainButton() as HTMLButtonElement).disabled).toBe(true);
    await fillRequired(user);
    expect((mainButton() as HTMLButtonElement).disabled).toBe(false);
    expect(mainButton().textContent).toBe('Copy instructions & open Claude');
  });

  test('pre-fills from the saved form but not subject or open answers', async () => {
    const saved: SavedForm = { level: 'A2', uiLanguage: 'French', targetLanguage: 'Spanish', material: false, exercises: 30, passPercent: 80, site: 'chatgpt', customUrl: '' };
    const { user } = setup({ saved });
    expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Level') as HTMLInputElement).value).toBe('A2');
    expect((screen.getByLabelText('Language to learn') as HTMLInputElement).value).toBe('Spanish');
    expect((screen.getByLabelText("I'll add my own files (course, notes…)") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('30 exercises · pass 80% · no written answers')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ChatGPT' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: /More options/ }));
    expect((screen.getByLabelText('Include written answers (graded by AI)') as HTMLInputElement).checked).toBe(false);
  });

  test('More options folds exercises, pass score and open answers', async () => {
    const { user } = setup();
    expect(screen.queryByLabelText('Exercises before the exam')).toBeNull();
    await user.click(screen.getByRole('button', { name: /More options/ }));
    const ex = screen.getByLabelText('Exercises before the exam');
    await user.clear(ex);
    await user.type(ex, '30');
    const pass = screen.getByLabelText('Pass score (%)');
    await user.clear(pass);
    await user.type(pass, '80');
    await user.click(screen.getByLabelText('Include written answers (graded by AI)'));
    expect(screen.getByText('30 exercises · pass 80% · written answers included')).toBeTruthy();
  });

  test('a number out of range snaps into range when leaving the field', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /More options/ }));
    const ex = screen.getByLabelText('Exercises before the exam') as HTMLInputElement;
    await user.clear(ex);
    await user.type(ex, '5');
    await user.tab();
    expect(ex.value).toBe('10');
    const pass = screen.getByLabelText('Pass score (%)') as HTMLInputElement;
    await user.clear(pass);
    await user.type(pass, '150');
    await user.tab();
    expect(pass.value).toBe('100');
    await user.clear(pass);
    await user.tab();
    expect(pass.value).toBe('70');
  });

  test('open answers note depends on the provider', async () => {
    const a = setup();
    await a.user.click(screen.getByRole('button', { name: /More options/ }));
    expect(screen.queryByText(NO_PROVIDER_NOTE)).toBeNull();
    await a.user.click(screen.getByLabelText('Include written answers (graded by AI)'));
    expect(screen.getByText(NO_PROVIDER_NOTE)).toBeTruthy();
    document.body.innerHTML = '';
    const b = setup({ hasProvider: true });
    await b.user.click(screen.getByRole('button', { name: /More options/ }));
    await b.user.click(screen.getByLabelText('Include written answers (graded by AI)'));
    expect(screen.getByText(PROVIDER_NOTE)).toBeTruthy();
    expect(screen.queryByText(NO_PROVIDER_NOTE)).toBeNull();
  });

  test('Copy instructions & open Claude saves, copies, opens, then shows the steps', async () => {
    const { api, calls, user } = setup();
    await fillRequired(user);
    await user.click(screen.getByLabelText("I'll add my own files (course, notes…)"));
    await user.click(mainButton());
    expect(await screen.findByText('Instructions copied')).toBeTruthy();
    expect(calls).toEqual(['savePending', 'saveForm', 'copy', 'openUrl']);
    const p = api.savePending.mock.calls[0][0];
    expect(p).toMatchObject({ exercisesPerCycle: 20, passScore: 0.7, subject: 'French conditional' });
    expect(Number.isFinite(Date.parse(p.at))).toBe(true);
    const f = api.saveForm.mock.calls[0][0];
    expect(f).not.toHaveProperty('subject');
    expect(f).not.toHaveProperty('openAllowed');
    expect(f).toMatchObject({ level: 'B1', site: 'claude' });
    expect(api.copy.mock.calls[0][0]).toContain('Subject: French conditional');
    expect(api.openUrl).toHaveBeenCalledWith('https://claude.ai/new');
    expect(screen.getByText(/✓ Copied/)).toBeTruthy();
    expect(screen.getByText(/Claude opened in your browser/)).toBeTruthy();
    expect(steps()).toEqual([STEPS[0], 'Add your files to the chat.', ...STEPS.slice(1)]);
  });

  test('DeepSeek chip opens DeepSeek; chips in order', async () => {
    const { api, user } = setup();
    const chips = ['Claude', 'ChatGPT', 'Gemini', 'Mistral', 'DeepSeek', 'Other…'].map((n) => screen.getByRole('button', { name: n }));
    for (let i = 1; i < chips.length; i++) expect(chips[i - 1].compareDocumentPosition(chips[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'DeepSeek' }));
    expect(mainButton().textContent).toBe('Copy instructions & open DeepSeek');
    await user.click(mainButton());
    expect(await screen.findByText('Instructions copied')).toBeTruthy();
    expect(api.openUrl).toHaveBeenCalledWith('https://chat.deepseek.com/');
  });

  test('Other… needs an https address', async () => {
    const { api, user } = setup();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Other…' }));
    const url = screen.getByLabelText('Chat site address');
    expect(screen.getByText("Enter the chat site's https:// address")).toBeTruthy();
    await user.type(url, 'http://x.org');
    expect((mainButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Use an https:// address')).toBeTruthy();
    await user.clear(url);
    await user.type(url, 'https://chat.example.org/');
    expect(mainButton().textContent).toBe('Copy instructions & open chat.example.org');
    expect(screen.queryByText('Use an https:// address')).toBeNull();
    await user.click(mainButton());
    expect(api.openUrl).toHaveBeenCalledWith('https://chat.example.org/');
  });

  test('copy fails: says so, keeps the pending values, Copy again retries', async () => {
    const { api, user } = setup({ copyFails: true });
    await fillRequired(user);
    await user.click(mainButton());
    expect(await screen.findByText(/Couldn't copy the instructions/)).toBeTruthy();
    expect(screen.getByText('https://claude.ai/new')).toBeTruthy();
    expect(api.savePending).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Copy again' }));
    expect(api.copy).toHaveBeenCalledTimes(2);
  });

  test('saving the form fails: says so and stays on the form', async () => {
    const { api, user } = setup();
    api.savePending.mockRejectedValueOnce(new Error('db locked'));
    await fillRequired(user);
    await user.click(mainButton());
    expect(await screen.findByText("Couldn't save your form values. Try again.")).toBeTruthy();
    expect(api.copy).not.toHaveBeenCalled();
    expect(screen.queryByText('Instructions copied')).toBeNull();
  });

  test('open fails: tells the user where to go', async () => {
    const { user } = setup({ openFails: true });
    await fillRequired(user);
    await user.click(mainButton());
    expect(await screen.findByText("Couldn't open your browser. Go to https://claude.ai/new yourself.")).toBeTruthy();
  });

  test('Back to form keeps values; Go to import; Cancel; no files step when unticked', async () => {
    const { api, user } = setup();
    await fillRequired(user);
    await user.click(mainButton());
    await screen.findByText('Instructions copied');
    expect(steps()).toEqual(STEPS);
    await user.click(screen.getByRole('button', { name: 'Open Claude again' }));
    expect(api.openUrl).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: 'Back to form' }));
    expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('French conditional');
    await user.click(mainButton());
    await screen.findByText('Instructions copied');
    await user.click(screen.getByRole('button', { name: 'Go to import' }));
    expect(api.openImport).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Back to form' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.openLibrary).toHaveBeenCalledOnce();
  });

  describe('a prompt copied earlier', () => {
    const pending: PendingCreate = { exercisesPerCycle: 30, passScore: 0.8, subject: 'French conditional', at: '2026-12-08T10:15:00.000Z' };
    const saved: SavedForm = { level: 'A2', uiLanguage: 'French', targetLanguage: '', material: false, exercises: 25, passPercent: 75, site: 'mistral', customUrl: '' };

    test('opens on the resume screen; Go to import', async () => {
      const { api, user } = setup({ pending });
      expect(screen.getByText('Instructions copied earlier')).toBeTruthy();
      expect(screen.getByText(/^For “French conditional” · /)).toBeTruthy();
      expect(screen.getByText("Paste the chat's answer in Import. Your pass score (80%) and exercises (30) will be used when you save.")).toBeTruthy();
      expect(screen.queryByLabelText('Subject')).toBeNull();
      expect(screen.queryByText(INTRO)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Go to import' }));
      expect(api.openImport).toHaveBeenCalled();
    });

    test('Start over clears it and shows the form', async () => {
      const { api, user } = setup({ pending, saved });
      await user.click(screen.getByRole('button', { name: 'Start over' }));
      expect(api.clearPending).toHaveBeenCalled();
      expect(((await screen.findByLabelText('Subject')) as HTMLInputElement).value).toBe('');
      expect((screen.getByLabelText('Level') as HTMLInputElement).value).toBe('A2');
      expect(screen.getByRole('button', { name: 'Mistral' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('Instructions copied earlier')).toBeNull();
    });

    test('Start over failing says so and stays', async () => {
      const { user } = setup({ pending, clearFails: true });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await user.click(screen.getByRole('button', { name: 'Start over' }));
      expect(await screen.findByText("Couldn't start over. Try again.")).toBeTruthy();
      expect(screen.queryByLabelText('Subject')).toBeNull();
      expect(screen.getByText('Instructions copied earlier')).toBeTruthy();
    });

    test('no pending: opens on the form', () => {
      setup({ pending: null });
      expect(screen.getByLabelText('Subject')).toBeTruthy();
      expect(screen.queryByText('Instructions copied earlier')).toBeNull();
    });
  });
});
