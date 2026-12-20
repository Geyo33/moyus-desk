// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import CompanionMenu from '../src/lib/companion/CompanionMenu.svelte';

function setup(props: { queued?: number; dndLabel?: string | null; dev?: boolean; wardrobeDot?: boolean; update?: string | null } = {}) {
  const on = {
    help: vi.fn(), queue: vi.fn(), topics: vi.fn(), importTopic: vi.fn(), createTopic: vi.fn(), dnd: vi.fn(), settings: vi.fn(), provider: vi.fn(),
    hide: vi.fn(), tryType: vi.fn(), chimeTest: vi.fn(), wardrobe: vi.fn(), play: vi.fn(), momentNow: vi.fn(), gradeBatch: vi.fn(), addPoints: vi.fn(), replayIntro: vi.fn(), update: vi.fn(),
  };
  render(CompanionMenu, { props: { queued: 0, dndLabel: null, dev: false, wardrobeDot: false, update: null, tags: ['studying', 'failed'], ...props, on } });
  return { on, user: userEvent.setup() };
}

/** Dev rows live in the Dev ▸ submenu. */
async function openDev(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('menuitem', { name: 'Dev ▸' }));
}

describe('CompanionMenu', () => {
  test('dev: Play ▸ lists the tags and plays the clicked one; Moment now', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: 'Play ▸' }));
    await user.click(screen.getByRole('menuitem', { name: 'failed' }));
    expect(on.play).toHaveBeenCalledWith('failed');
    // (the page closes the menu on a pick; here the submenu is still open)
    await user.click(screen.getByRole('menuitem', { name: 'Moment now' }));
    expect(on.momentNow).toHaveBeenCalledOnce();
  });

  test('release: no Play menu', () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: 'Play ▸' })).toBeNull();
  });

  test('a known update has its row right before Settings', async () => {
    const { on, user } = setup({ update: '0.2.1' });
    const names = screen.getAllByRole('menuitem').map((b) => b.textContent?.trim());
    expect(names[names.indexOf('Settings') - 1]).toBe('Update to 0.2.1…');
    await user.click(screen.getByRole('menuitem', { name: 'Update to 0.2.1…' }));
    expect(on.update).toHaveBeenCalledOnce();
  });

  test('no update row without one', () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: /Update/ })).toBeNull();
  });

  test('no Queue row when nothing is queued', () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: /Queue/ })).toBeNull();
  });

  test('Queue (2) opens the queue', async () => {
    const { on, user } = setup({ queued: 2 });
    await user.click(screen.getByRole('menuitem', { name: 'Queue (2)' }));
    expect(on.queue).toHaveBeenCalledOnce();
  });

  test('do-not-disturb submenu: For 1 hour; no Turn off while off', async () => {
    const { on, user } = setup();
    await user.click(screen.getByRole('menuitem', { name: /^Do not disturb/ }));
    expect(screen.queryByRole('menuitem', { name: 'Turn off' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'For 1 hour' }));
    expect(on.dnd).toHaveBeenCalledWith('hour');
  });

  test('while on: the row shows until when, and Turn off is there', async () => {
    const { on, user } = setup({ dndLabel: 'until 14:30' });
    await user.click(screen.getByRole('menuitem', { name: 'Do not disturb · until 14:30' }));
    await user.click(screen.getByRole('menuitem', { name: 'Turn off' }));
    expect(on.dnd).toHaveBeenCalledWith('off');
  });

  test('Create topic… then Import topic… right after Topics', async () => {
    const { on, user } = setup();
    const names = screen.getAllByRole('menuitem').map((b) => b.textContent!.trim());
    expect(names.indexOf('Create topic…')).toBe(names.indexOf('Topics') + 1);
    expect(names.indexOf('Import topic…')).toBe(names.indexOf('Topics') + 2);
    await user.click(screen.getByRole('menuitem', { name: 'Create topic…' }));
    expect(on.createTopic).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('menuitem', { name: 'Import topic…' }));
    expect(on.importTopic).toHaveBeenCalledOnce();
  });

  test('Help me study, Topics, Settings, Hide', async () => {
    const { on, user } = setup();
    await user.click(screen.getByRole('menuitem', { name: 'Help me study' }));
    await user.click(screen.getByRole('menuitem', { name: 'Topics' }));
    await user.click(screen.getByRole('menuitem', { name: 'Settings' }));
    await user.click(screen.getByRole('menuitem', { name: 'Hide' }));
    expect([on.help, on.topics, on.settings, on.hide].every((f) => f.mock.calls.length === 1)).toBe(true);
  });

  test('Provider item', async () => {
    const { on, user } = setup();
    await user.click(screen.getByRole('menuitem', { name: 'Provider' }));
    expect(on.provider).toHaveBeenCalledOnce();
  });

  test('dev rows only in dev builds', async () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: /Try a type/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Chime/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Wear/ })).toBeNull();
  });

  test('dev menu has no Wear ▸ (the Wardrobe try-on replaces it)', async () => {
    const { user } = setup({ dev: true });
    await openDev(user);
    expect(screen.queryByRole('menuitem', { name: /Wear/ })).toBeNull();
  });

  test('Wardrobe opens the Wardrobe', async () => {
    const { on, user } = setup();
    await user.click(screen.getByRole('menuitem', { name: 'Wardrobe' }));
    expect(on.wardrobe).toHaveBeenCalledOnce();
  });

  test('the new-items dot shows only with wardrobeDot', () => {
    setup();
    expect(screen.queryByLabelText('new items')).toBeNull();
  });

  test('the new-items dot shows with wardrobeDot', () => {
    setup({ wardrobeDot: true });
    expect(screen.getByLabelText('new items')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Wardrobe/ })).toBeTruthy();
  });

  test('dev: the chime test says it hides the companion', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: 'Hide + chime in 5 s' }));
    expect(on.chimeTest).toHaveBeenCalledOnce();
  });

  test('dev: Try a type lists the types', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: /Try a type/ }));
    await user.click(screen.getByRole('menuitem', { name: 'mcq' }));
    expect(on.tryType).toHaveBeenCalledWith('mcq');
  });

  test('dev: Grade test batch', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: 'Grade test batch' }));
    expect(on.gradeBatch).toHaveBeenCalledOnce();
  });

  test('dev: the main menu keeps one Dev ▸ row so it fits the window at x3', () => {
    setup({ dev: true });
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent!.trim())).toEqual([
      'Help me study', 'Topics', 'Create topic…', 'Import topic…', 'Wardrobe', 'Do not disturb', 'Settings', 'Provider', 'Hide', 'Dev ▸',
    ]);
  });

  test('release: no Dev menu', () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: 'Dev ▸' })).toBeNull();
  });

  test('dev: Add 100 ★', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: 'Add 100 ★' }));
    expect(on.addPoints).toHaveBeenCalledOnce();
  });

  test('dev: Replay first launch', async () => {
    const { on, user } = setup({ dev: true });
    await openDev(user);
    await user.click(screen.getByRole('menuitem', { name: 'Replay first launch' }));
    expect(on.replayIntro).toHaveBeenCalledOnce();
  });

  test('release: no Grade test batch', () => {
    setup();
    expect(screen.queryByRole('menuitem', { name: 'Grade test batch' })).toBeNull();
  });
});
