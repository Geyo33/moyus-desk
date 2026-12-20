// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import WaitingBubble from '../src/lib/companion/WaitingBubble.svelte';
import type { WaitingInfo } from '../src/lib/study/status';

const nowMs = new Date(2026, 11, 4, 10).getTime();
function setup(w: Partial<WaitingInfo>) {
  const onretry = vi.fn();
  const onprovider = vi.fn();
  const waiting: WaitingInfo = { examId: 1, error: null, nextRetryAt: null, inFlight: false, ...w };
  render(WaitingBubble, { props: { waiting, nowMs, onretry, onprovider } });
  return { onretry, onprovider, user: userEvent.setup() };
}

describe('WaitingBubble', () => {
  test('a refused key: the reason, Retry now and Provider…', async () => {
    const { onretry, onprovider, user } = setup({ error: 'bad_key' });
    expect(screen.getByText('Waiting for results')).toBeTruthy();
    expect(screen.getByText("Can't grade: the key was refused")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(onretry).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Provider…' }));
    expect(onprovider).toHaveBeenCalledOnce();
  });

  test('in flight: Retry now disabled, no Provider…', () => {
    setup({ inFlight: true, error: 'bad_key' });
    expect(screen.getByText('Grading your answers…')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Retry now' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Provider…' })).toBeNull();
  });

  test('offline: countdown, no Provider…', () => {
    setup({ error: 'network', nextRetryAt: nowMs + 120_000 });
    expect(screen.getByText('Offline, retrying in 2 min')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Provider…' })).toBeNull();
  });
});
