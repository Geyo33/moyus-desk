// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import WelcomeView from '../src/lib/panel/WelcomeView.svelte';
import type { WelcomePayload } from '../src/lib/panel/protocol';

const CARDS = [
  { source: 'builtin:general-knowledge', title: 'General knowledge', note: 'Beginner · works offline', series: false },
  { source: 'builtin:solar-system-1', title: 'The Solar System', note: 'Series · 3 parts', series: true },
];
const base: WelcomePayload = { step: 1, cards: CARDS, selected: null, hasProvider: false, askIntervalMin: 15, updates: { supported: true, weekly: true } };

function setup(p: Partial<WelcomePayload> = {}, o: { supported?: boolean } = {}) {
  const onaction = vi.fn();
  const autostart = { supported: o.supported ?? true, isEnabled: vi.fn(async () => false), set: vi.fn(async (_on: boolean) => {}) };
  render(WelcomeView, { props: { payload: { ...base, ...p }, autostart, onaction } });
  return { onaction, autostart, user: userEvent.setup() };
}

describe('WelcomeView', () => {
  test('step 1 lists the cards; Next is disabled until one is picked; a click selects', async () => {
    const { onaction, user } = setup();
    expect(screen.getByText('A first topic')).toBeTruthy();
    expect(screen.getByText('Series · 3 parts')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('radio', { name: /General knowledge/ }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'select', source: 'builtin:general-knowledge' });
  });

  test('with a selection Next sends next', async () => {
    const { onaction, user } = setup({ selected: 'builtin:general-knowledge' });
    expect((screen.getByRole('radio', { name: /General knowledge/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'next' });
  });

  test('Make my own and Import a file send create and import', async () => {
    const { onaction, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Make my own with an AI chat…' }));
    await user.click(screen.getByRole('button', { name: 'Import a file…' }));
    expect(onaction.mock.calls.map((c) => c[0])).toEqual([{ kind: 'create' }, { kind: 'import' }]);
  });

  test('a refused start shows its message', () => {
    setup({ message: 'Nope.' });
    expect(screen.getByText('Nope.')).toBeTruthy();
  });

  test('step 2 offers the provider and Skip for now; Back goes back', async () => {
    const { onaction, user } = setup({ step: 2, selected: 'x' });
    expect(screen.getByText('AI grading (optional)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Sign in with ChatGPT' }));
    await user.click(screen.getByRole('button', { name: 'Use an API key…' }));
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onaction.mock.calls.map((c) => c[0])).toEqual([{ kind: 'provider' }, { kind: 'provider' }, { kind: 'next' }, { kind: 'back' }]);
  });

  test('step 2 with a provider connected says so and reads Next', () => {
    setup({ step: 2, selected: 'x', hasProvider: true });
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull();
  });

  test('step 3: Start studying registers launch at startup when ticked, then sends start with the interval', async () => {
    const { onaction, autostart, user } = setup({ step: 3, selected: 'x' });
    const box = screen.getByLabelText('Start Moyu when Windows starts') as HTMLInputElement;
    expect(box.checked).toBe(false);
    await user.click(box);
    const field = screen.getByLabelText(/Ask for help every/) as HTMLInputElement;
    await user.clear(field);
    await user.type(field, '20');
    await user.click(screen.getByRole('button', { name: 'Start studying' }));
    expect(autostart.set).toHaveBeenCalledWith(true);
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'start', askIntervalMin: 20, weeklyUpdates: true });
  });

  test('step 3: launch at startup left off is not registered; the interval is clamped to 1–60', async () => {
    const { onaction, autostart, user } = setup({ step: 3, selected: 'x' });
    const field = screen.getByLabelText(/Ask for help every/) as HTMLInputElement;
    await user.clear(field);
    await user.type(field, '500');
    await user.click(screen.getByRole('button', { name: 'Start studying' }));
    expect(autostart.set).not.toHaveBeenCalled();
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'start', askIntervalMin: 60, weeklyUpdates: true });
  });

  test('step 3: weekly updates start ticked; unticked is sent', async () => {
    const { onaction, user } = setup({ step: 3, selected: 'x' });
    const box = screen.getByLabelText('Check for updates every week') as HTMLInputElement;
    expect(box.checked).toBe(true);
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Start studying' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'start', askIntervalMin: 15, weeklyUpdates: false });
  });

  test('step 3: turned off before, it starts unticked; in a dev build it is disabled', () => {
    setup({ step: 3, selected: 'x', updates: { supported: false, weekly: false } });
    const box = screen.getByLabelText('Check for updates every week') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
  });

  test('step 3 in a dev build: the startup box is disabled with a note', () => {
    setup({ step: 3, selected: 'x' }, { supported: false });
    expect((screen.getByLabelText('Start Moyu when Windows starts') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Release builds only')).toBeTruthy();
  });

  test('three dots show the step', () => {
    setup({ step: 2, selected: 'x' });
    expect(screen.getByLabelText('Step 2 of 3')).toBeTruthy();
  });
});
