// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import ProgressBar from '../src/lib/companion/ProgressBar.svelte';

describe('ProgressBar', () => {
  test('shows answered / total', () => {
    render(ProgressBar, { props: { answered: 5, total: 10 } });
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('5');
    expect(bar.getAttribute('aria-valuemax')).toBe('10');
    expect(bar.getAttribute('aria-label')).toBe('Study time');
    expect(screen.getByText('5/10')).toBeTruthy();
  });

  test('a custom label replaces answered / total', () => {
    render(ProgressBar, { props: { answered: 200, total: 900, label: 'study 3:20 / 15:00' } });
    expect(screen.getByText('study 3:20 / 15:00')).toBeTruthy();
    expect(screen.queryByText('200/900')).toBeNull();
  });
});
