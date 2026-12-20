// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import Bubble from '../src/lib/companion/Bubble.svelte';

describe('Bubble', () => {
  test('shows the question and lesson, and each button sends its action', async () => {
    const onaction = vi.fn();
    render(Bubble, { props: { lessonTitle: 'Past tense', onaction } });
    expect(screen.getByText('Can you help me?')).toBeTruthy();
    expect(screen.getByText('Past tense')).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Help now' }));
    await user.click(screen.getByRole('button', { name: 'Later' }));
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onaction.mock.calls).toEqual([['help'], ['later'], ['skip']]);
  });
});
