// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ResultBubble from '../src/lib/companion/ResultBubble.svelte';

describe('ResultBubble', () => {
  test('passed with points and unlock', () => {
    render(ResultBubble, { props: { passed: true, score: 1, points: 62, unlocked: ['Grad cap'], onopen: () => {} } });
    expect(screen.getByText('Passed! 100%')).toBeTruthy();
    expect(screen.getByText('+62 ★')).toBeTruthy();
    expect(screen.getByText('New: Grad cap!')).toBeTruthy();
  });

  test('first pass: the bonus shows beside the points', () => {
    render(ResultBubble, { props: { passed: true, score: 0.8, points: 40, bonus: 30, unlocked: ['Grad cap'], onopen: () => {} } });
    expect(screen.getByText('+40 ★')).toBeTruthy();
    expect(screen.getByText('+30 ★ first pass')).toBeTruthy();
    expect(screen.getByText('New: Grad cap!')).toBeTruthy();
  });

  test('no bonus line without a bonus', () => {
    render(ResultBubble, { props: { passed: true, score: 0.8, points: 40, bonus: null, unlocked: [], onopen: () => {} } });
    expect(screen.queryByText(/first pass/)).toBeNull();
  });

  test('old exam with no points: no star line', () => {
    render(ResultBubble, { props: { passed: true, score: 0.9, points: null, unlocked: [], onopen: () => {} } });
    expect(screen.queryByText(/★/)).toBeNull();
  });

  test('passed: score and See results', async () => {
    const onopen = vi.fn();
    render(ResultBubble, { props: { passed: true, score: 0.82, points: 41, unlocked: [], onopen } });
    expect(screen.getByText('Passed! 82%')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'See results' }));
    expect(onopen).toHaveBeenCalledOnce();
  });

  test('failed wording', () => {
    render(ResultBubble, { props: { passed: false, score: 0.58, points: 0, unlocked: [], onopen: () => {} } });
    expect(screen.getByText('Not this time: 58%')).toBeTruthy();
    expect(screen.queryByText(/★/)).toBeNull();
  });
});
