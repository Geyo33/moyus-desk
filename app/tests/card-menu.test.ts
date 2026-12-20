// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import CardMenu from '../src/lib/panel/CardMenu.svelte';

type Item = { label: string; danger?: boolean; onpick: () => void };

function setup(items: Item[], open = false) {
  const ontoggle = vi.fn();
  const onclose = vi.fn();
  const r = render(CardMenu, { props: { items, open, ontoggle, onclose } });
  return { ...r, ontoggle, onclose, user: userEvent.setup() };
}
const reset = (): Item => ({ label: 'Reset progress…', onpick: vi.fn() });
const more = () => screen.getByRole('button', { name: 'More actions' });

describe('CardMenu', () => {
  afterEach(() => vi.restoreAllMocks());

  test('no items renders no button', () => {
    setup([]);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  test('⋯ calls ontoggle; aria-expanded follows open', async () => {
    const { ontoggle, user, rerender } = setup([reset()]);
    expect(more().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
    await user.click(more());
    expect(ontoggle).toHaveBeenCalledTimes(1);
    await rerender({ open: true });
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('group', { name: 'More actions' })).toBeTruthy();
  });

  test('picking an item calls its onpick', async () => {
    const item = reset();
    const { ontoggle, onclose, user } = setup([item], true);
    await user.click(screen.getByRole('button', { name: 'Reset progress…' }));
    expect(item.onpick).toHaveBeenCalledTimes(1);
    expect(ontoggle).not.toHaveBeenCalled();
    expect(onclose).not.toHaveBeenCalled();
  });

  test('first item gets focus on open', async () => {
    const { rerender } = setup([reset(), { label: 'Remove from library…', danger: true, onpick: vi.fn() }]);
    await rerender({ open: true });
    await tick();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset progress…' }));
  });

  test('Escape closes and focuses ⋯', async () => {
    const { onclose, user } = setup([reset()], true);
    await tick();
    await user.keyboard('{Escape}');
    expect(onclose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(more());
  });

  test('Escape does nothing while closed', async () => {
    const { onclose, user } = setup([reset()]);
    await user.keyboard('{Escape}');
    expect(onclose).not.toHaveBeenCalled();
  });

  test('pointerdown outside closes; on ⋯ does not', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.appendChild(outside);
    const { onclose, ontoggle, user } = setup([reset()], true);
    await user.click(outside);
    // pointerdown closes; the focus leaving the menu may close it again (harmless).
    expect(onclose).toHaveBeenCalled();
    onclose.mockClear();
    await user.click(more());
    expect(onclose).not.toHaveBeenCalled();
    expect(ontoggle).toHaveBeenCalledTimes(1);
    outside.remove();
  });

  test('tabbing out of the menu closes it; tabbing inside does not', async () => {
    const after = document.createElement('button');
    after.textContent = 'After';
    const { onclose, user } = setup([reset(), { label: 'Remove from library…', danger: true, onpick: vi.fn() }], true);
    document.body.appendChild(after);
    await tick();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove from library…' }));
    expect(onclose).not.toHaveBeenCalled();
    await user.tab();
    expect(document.activeElement).toBe(after);
    expect(onclose).toHaveBeenCalledTimes(1);
    after.remove();
  });

  test('danger item has class danger', () => {
    setup([reset(), { label: 'Remove from library…', danger: true, onpick: vi.fn() }], true);
    expect(screen.getByRole('button', { name: 'Remove from library…' }).classList.contains('danger')).toBe(true);
    expect(screen.getByRole('button', { name: 'Reset progress…' }).classList.contains('danger')).toBe(false);
  });

  test.each([
    [190, true],
    [40, false],
  ])('opens upward when no room below (button bottom %i)', async (bottom, up) => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom, top: bottom - 26 } as DOMRect);
    const { rerender } = setup([reset()]);
    await rerender({ open: true });
    await tick();
    expect(screen.getByRole('group', { name: 'More actions' }).classList.contains('up')).toBe(up);
  });
});
