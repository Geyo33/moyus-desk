// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import UpdateSection from '../src/lib/panel/UpdateSection.svelte';
import type { UpdatePhase, UpdateStatus } from '../src/lib/panel/protocol';

const base: UpdateStatus = { supported: true, version: '0.1.0', weekly: true, ask: false, found: null, phase: 'idle', pct: 0 };

function setup(s: Partial<UpdateStatus> = {}) {
  const onaction = vi.fn();
  const onopen = vi.fn();
  const r = render(UpdateSection, { props: { status: { ...base, ...s }, onaction, onopen } });
  return { onaction, onopen, user: userEvent.setup(), show: (n: Partial<UpdateStatus>) => r.rerender({ status: { ...base, ...s, ...n } }) };
}
const tick = () => screen.getByLabelText('Check for updates every week') as HTMLInputElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('weekly tick', () => {
  test('a click asks for the change; the box shows what the companion says', async () => {
    const { onaction, user, show } = setup();
    expect(tick().checked).toBe(true);
    await user.click(tick());
    expect(onaction).toHaveBeenCalledWith({ kind: 'weekly', on: false });
    await show({ weekly: false });
    expect(tick().checked).toBe(false);
  });
  test('a refused change leaves the box as it was, and a second click asks the same', async () => {
    const { onaction, user, show } = setup();
    await user.click(tick());
    await show({ weekly: true });
    expect(tick().checked).toBe(true);
    await user.click(tick());
    expect(onaction.mock.calls.map((c) => c[0])).toEqual([{ kind: 'weekly', on: false }, { kind: 'weekly', on: false }]);
  });
});

test('Check now', async () => {
  const { onaction, user } = setup();
  await user.click(button('Check now'));
  expect(onaction).toHaveBeenCalledWith({ kind: 'check' });
});

test.each<UpdatePhase>(['checking', 'downloading', 'installing'])('both buttons are off while %s', (phase) => {
  setup({ phase, found: '0.2.1' });
  expect(button('Check now').disabled).toBe(true);
  expect(button('Install and restart').disabled).toBe(true);
});

test('an update: version, notes and install', async () => {
  const { onaction, onopen, user } = setup({ found: '0.2.1' });
  expect(screen.getByText('Version 0.2.1 is out.')).toBeTruthy();
  await user.click(button("What's new"));
  expect(onopen).toHaveBeenCalledWith('notes');
  await user.click(button('Install and restart'));
  expect(onaction).toHaveBeenCalledWith({ kind: 'install' });
});

test('no update: no install button', () => {
  setup();
  expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();
  expect(screen.queryByRole('button', { name: "What's new" })).toBeNull();
});

test.each<[UpdatePhase, string]>([
  ['checking', 'Checking…'],
  ['latest', 'You have the latest version.'],
  ['check-failed', "Couldn't check for updates. Try again later."],
  ['downloading', 'Downloading… 45%'],
  ['installing', 'Moyu will close and come back in a moment.'],
  ['busy', 'Finish what you have open, or let the exam end, then click Install again.'],
  ['download-failed', "The download didn't work. Try again."],
  ['bad-update', "This update didn't pass its safety check, so it wasn't installed."],
  ['install-failed', "Couldn't start the installer. Try again."],
])('%s says "%s"', (phase, text) => {
  setup({ phase, pct: 45 });
  expect(screen.getByRole('status').textContent?.trim()).toBe(text);
});

test('the version line opens the source and the licenses', async () => {
  const { onopen, user } = setup();
  expect(screen.getByText("Moyu's Desk 0.1.0")).toBeTruthy();
  await user.click(button('Source code'));
  await user.click(button('Licenses'));
  expect(onopen.mock.calls).toEqual([['source'], ['licenses']]);
});

test('dev builds: no checking, but the version line works', async () => {
  const { onopen, user } = setup({ supported: false });
  expect(tick().disabled).toBe(true);
  expect(button('Check now').disabled).toBe(true);
  expect(screen.getByText('Release builds only')).toBeTruthy();
  await user.click(button('Licenses'));
  expect(onopen).toHaveBeenCalledWith('licenses');
});
