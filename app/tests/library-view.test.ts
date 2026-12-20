// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import LibraryView from '../src/lib/panel/LibraryView.svelte';
import type { LibraryEntry, LibraryRow, SeriesGroup } from '../src/lib/topics/library';

const row = (o: Partial<LibraryRow>): LibraryRow => ({
  source: 's', kind: 'file', title: 'T', status: 'new', active: false, autoCount: 10, openCount: 0, offline: true,
  errors: [], moreErrors: 0, warnings: [], note: null, canStudy: true, studyLabel: 'Study this', results: 'none', reason: null, canUnload: false, canReset: false, canRemove: false, openLeftOut: 0, waiting: null, canRetry: false, waitingNeedsProvider: false, part: null, locked: null, canShare: false, ...o,
});

function setup(rows: (LibraryRow | SeriesGroup)[], draft: { have: number; of: number } | null = null) {
  const onaction = vi.fn();
  const entries: LibraryEntry[] = rows.map((r) => ('kind' in r && r.kind === 'series' ? r : { kind: 'topic', row: r as LibraryRow }));
  const r = render(LibraryView, { props: { entries, draft, onaction } });
  const toEntries = (rs: (LibraryRow | SeriesGroup)[]): LibraryEntry[] =>
    rs.map((x) => ('kind' in x && x.kind === 'series' ? x : { kind: 'topic', row: x as LibraryRow }));
  return { onaction, user: userEvent.setup(), rerender: (rs: (LibraryRow | SeriesGroup)[]) => r.rerender({ entries: toEntries(rs) }) };
}

/** Opens the ⋯ menu of a card, then clicks one of its items. */
async function pick(user: ReturnType<typeof userEvent.setup>, card: HTMLElement, label: string) {
  await user.click(within(card).getByRole('button', { name: 'More actions' }));
  await user.click(within(card).getByRole('button', { name: label }));
}

describe('LibraryView', () => {
  test('a message is an error by default; tone info is plain', () => {
    const { unmount } = render(LibraryView, { props: { entries: [], message: 'No luck', onaction: vi.fn() } });
    expect(screen.getByText('No luck').classList.contains('error')).toBe(true);
    unmount();
    render(LibraryView, { props: { entries: [], message: 'Shared: x.moyu', tone: 'info', onaction: vi.fn() } });
    expect(screen.getByText('Shared: x.moyu').classList.contains('error')).toBe(false);
  });

  test('rows show title, status and offline badge', () => {
    setup([row({ title: 'Spanish', status: 'in_progress' })]);
    const r = screen.getByRole('article', { name: 'Spanish' });
    expect(within(r).getByText('In progress')).toBeTruthy();
    expect(within(r).getByText(/works offline/i)).toBeTruthy();
  });

  test('Study this sends the row source', async () => {
    const { onaction, user } = setup([row({ source: 'builtin:a', title: 'A' }), row({ source: 'b.json', title: 'B' })]);
    await user.click(within(screen.getByRole('article', { name: 'B' })).getByRole('button', { name: 'Study this' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'study', source: 'b.json' });
  });

  test('a completed row offers Replay, which sends study', async () => {
    const { onaction, user } = setup([row({ source: 'c', title: 'Done', status: 'completed', studyLabel: 'Replay' })]);
    await user.click(within(screen.getByRole('article', { name: 'Done' })).getByRole('button', { name: 'Replay' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'study', source: 'c' });
  });

  test('Results buttons: new and seen, none without exams', async () => {
    const { onaction, user } = setup([
      row({ source: 'n', title: 'New', results: 'new' }),
      row({ source: 's', title: 'Seen', results: 'seen' }),
      row({ source: 'x', title: 'None' }),
    ]);
    await user.click(within(screen.getByRole('article', { name: 'New' })).getByRole('button', { name: 'Results (new)' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'results', source: 'n' });
    expect(within(screen.getByRole('article', { name: 'Seen' })).getByRole('button', { name: 'Results' })).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'None' })).queryByRole('button', { name: /Results/ })).toBeNull();
  });

  test('a row with errors lists them and has no Study button', () => {
    setup([row({ title: 'Bad', canStudy: false, errors: ['ex-1: broken'], moreErrors: 2 })]);
    const r = screen.getByRole('article', { name: 'Bad' });
    expect(within(r).getByText('ex-1: broken')).toBeTruthy();
    expect(within(r).getByText(/and 2 more/)).toBeTruthy();
    expect(within(r).queryByRole('button', { name: 'Study this' })).toBeNull();
  });

  test('active row, open banner, reason and note', () => {
    setup([
      row({ source: 'act', title: 'Act', active: true, canStudy: false }),
      row({ source: 'mixed', title: 'Mixed', openCount: 2, openLeftOut: 2, offline: false, note: 'File changed; used from the next cycle' }),
      row({ source: 'open', title: 'Open', canStudy: false, autoCount: 0, openCount: 3, openLeftOut: 3, offline: false, reason: 'Only open exercises; connect a provider to study it' }),
    ]);
    expect(within(screen.getByRole('article', { name: 'Act' })).getByText('Active')).toBeTruthy();
    const mixed = screen.getByRole('article', { name: 'Mixed' });
    expect(within(mixed).getByText(/2 open exercises are left out/)).toBeTruthy();
    expect(within(mixed).getByText('File changed; used from the next cycle')).toBeTruthy();
    const open = screen.getByRole('article', { name: 'Open' });
    expect(within(open).getByText(/connect a provider to study it/)).toBeTruthy();
    expect(within(open).queryByText(/left out/)).toBeNull();
    expect(within(open).getByRole('button', { name: 'Connect a provider' })).toBeTruthy();
  });

  test('counts: split auto / open when there are open exercises, total otherwise', () => {
    setup([
      row({ source: 'm', title: 'Mixed', autoCount: 8, openCount: 2, offline: false }),
      row({ source: 'a', title: 'Auto', autoCount: 10 }),
    ]);
    expect(within(screen.getByRole('article', { name: 'Mixed' })).getByText('8 auto · 2 open')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Auto' })).getByText('10 exercises')).toBeTruthy();
  });

  test('Create topic… then Import topic… come first', async () => {
    const { onaction, user } = setup([]);
    expect(screen.getAllByRole('button')[0].textContent).toBe('Create topic…');
    expect(screen.getAllByRole('button')[1].textContent).toBe('Import topic…');
    await user.click(screen.getByRole('button', { name: 'Create topic…' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'create' });
    await user.click(screen.getByRole('button', { name: 'Import topic…' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'import' });
  });

  test('Rescan and Open folder', async () => {
    const { onaction, user } = setup([]);
    await user.click(screen.getByRole('button', { name: 'Rescan' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'rescan' });
    await user.click(screen.getByRole('button', { name: 'Open folder' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'open-folder' });
  });

  test('Unload sends unload; no Unload or Reset without the flags', async () => {
    const { onaction, user } = setup([
      row({ source: 'act', title: 'Act', active: true, canStudy: false, canUnload: true }),
      row({ source: 'x', title: 'Plain' }),
    ]);
    const plain = screen.getByRole('article', { name: 'Plain' });
    expect(within(plain).queryByRole('button', { name: 'Unload' })).toBeNull();
    expect(within(plain).queryByRole('button', { name: 'More actions' })).toBeNull();
    await user.click(within(screen.getByRole('article', { name: 'Act' })).getByRole('button', { name: 'Unload' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'unload' });
  });

  test('Reset asks first; Yes sends reset with the source', async () => {
    const { onaction, user } = setup([row({ source: 'r', title: 'R', canReset: true })]);
    const r = screen.getByRole('article', { name: 'R' });
    await pick(user, r, 'Reset progress…');
    expect(onaction).not.toHaveBeenCalled();
    expect(within(r).getByText('Reset progress? Answers in this round are lost.')).toBeTruthy();
    await user.click(within(r).getByRole('button', { name: 'Yes' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'reset', source: 'r' });
    expect(within(r).queryByText('Reset progress? Answers in this round are lost.')).toBeNull();
  });

  test('any other action closes an open Reset confirm', async () => {
    const { onaction, user } = setup([row({ source: 'r', title: 'R', canReset: true }), row({ source: 'b', title: 'B' })]);
    const r = screen.getByRole('article', { name: 'R' });
    await pick(user, r, 'Reset progress…');
    await user.click(within(screen.getByRole('article', { name: 'B' })).getByRole('button', { name: 'Study this' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'study', source: 'b' });
    expect(within(r).queryByText(/Reset progress\?/)).toBeNull();
    await pick(user, r, 'Reset progress…');
    await user.click(screen.getByRole('button', { name: 'Rescan' }));
    expect(within(r).queryByText(/Reset progress\?/)).toBeNull();
  });

  test('Remove asks first; Yes sends remove with the source; Cancel sends nothing', async () => {
    const { onaction, user } = setup([row({ source: 'gone.json', title: 'G', kind: 'removed', note: 'File removed', canRemove: true })]);
    const r = screen.getByRole('article', { name: 'G' });
    await pick(user, r, 'Remove from library…');
    expect(onaction).not.toHaveBeenCalled();
    expect(within(r).getByText('Remove from library? Its progress and results are deleted. Points you earned stay.')).toBeTruthy();
    await user.click(within(r).getByRole('button', { name: 'Cancel' }));
    expect(onaction).not.toHaveBeenCalled();
    expect(within(r).queryByText(/Remove from library?/)).toBeNull();
    await pick(user, r, 'Remove from library…');
    await user.click(within(r).getByRole('button', { name: 'Yes' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'remove', source: 'gone.json' });
  });

  test('no Remove without canRemove; Reset and Remove confirms are separate', async () => {
    setup([row({ source: 'a', title: 'A', canReset: true }), row({ source: 'g', title: 'G', canReset: true, canRemove: true })]);
    const a = screen.getByRole('article', { name: 'A' });
    const user = userEvent.setup();
    await user.click(within(a).getByRole('button', { name: 'More actions' }));
    expect(within(a).getByRole('button', { name: 'Reset progress…' })).toBeTruthy();
    expect(within(a).queryByRole('button', { name: 'Remove from library…' })).toBeNull();
    const g = screen.getByRole('article', { name: 'G' });
    await pick(user, g, 'Reset progress…');
    expect(within(g).getByText(/Reset progress?/)).toBeTruthy();
    expect(within(g).queryByText(/Remove from library?/)).toBeNull();
  });

  test('Cancel sends nothing and closes the confirm', async () => {
    const { onaction, user } = setup([row({ source: 'r', title: 'R', canReset: true })]);
    const r = screen.getByRole('article', { name: 'R' });
    await pick(user, r, 'Reset progress…');
    await user.click(within(r).getByRole('button', { name: 'Cancel' }));
    expect(onaction).not.toHaveBeenCalled();
    expect(within(r).queryByText(/Reset progress\?/)).toBeNull();
    expect(within(r).getByRole('button', { name: 'More actions' })).toBeTruthy();
  });
});

describe('LibraryView: providers and waiting', () => {
  test('left-out banner with Connect a provider', async () => {
    const { onaction, user } = setup([row({ source: 'm', title: 'M', openCount: 2, autoCount: 4, openLeftOut: 2 })]);
    const r = screen.getByRole('article', { name: 'M' });
    expect(within(r).getByText('2 open exercises are left out until a provider is connected.')).toBeTruthy();
    await user.click(within(r).getByRole('button', { name: 'Connect a provider' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'provider' });
  });

  test('no banner when nothing is left out', () => {
    setup([row({ source: 'm', title: 'M', openCount: 2, autoCount: 4, openLeftOut: 0 })]);
    expect(screen.queryByText(/left out/)).toBeNull();
  });

  test('a waiting row: its line, Retry now and Provider…', async () => {
    const { onaction, user } = setup([row({ source: 'w', title: 'W', waiting: "Can't grade: the key was refused", canRetry: true, waitingNeedsProvider: true })]);
    const r = screen.getByRole('article', { name: 'W' });
    expect(within(r).getByText("Can't grade: the key was refused")).toBeTruthy();
    await user.click(within(r).getByRole('button', { name: 'Retry now' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'retry', source: 'w' });
    await user.click(within(r).getByRole('button', { name: 'Provider…' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'provider' });
  });

  test('a request on its way: no Retry now', () => {
    setup([row({ source: 'w', title: 'W', waiting: 'Grading your answers…', canRetry: false })]);
    expect(screen.queryByRole('button', { name: 'Retry now' })).toBeNull();
  });
});

describe('LibraryView series', () => {
  const group = (): SeriesGroup => ({
    kind: 'series', id: 's1', title: 'Solar system', of: 3, active: true, canShare: false,
    track: [{ part: 1, state: 'done' }, { part: 2, state: 'current' }, { part: 3, state: 'locked' }],
    parts: [
      { kind: 'part', row: row({ source: 'p1.json', title: 'Solar system 1: planets', part: 1, status: 'completed', studyLabel: 'Replay', results: 'seen' }) },
      { kind: 'part', row: row({ source: 'p2.json', title: 'Solar system 2: moons', part: 2, status: 'in_progress', active: true, canStudy: false, canUnload: true }) },
      { kind: 'part', row: row({ source: 'p3.json', title: 'Solar system 3: dwarfs', part: 3, canStudy: false, locked: '🔒 Pass part 2 first' }) },
    ],
  });

  test('a series group shows its title, track and part rows', () => {
    setup([group()]);
    const card = screen.getByRole('article', { name: 'Solar system' });
    expect(within(card).getByText('Series · 3')).toBeTruthy();
    expect(within(card).getByText('1 ✓')).toBeTruthy();
    expect(within(card).getByText('2 · in progress')).toBeTruthy();
    expect(within(card).getByText('3 🔒')).toBeTruthy();
    expect(within(card).getByText('🔒 Pass part 2 first')).toBeTruthy();
    expect(within(card).getByText('3 · Solar system 3: dwarfs')).toBeTruthy();
    expect(within(card).queryAllByRole('button', { name: /Study this/ })).toHaveLength(0);
  });

  test('a missing part shows in italics with no buttons', () => {
    const g = group();
    g.parts[2] = { kind: 'missing', part: 3 };
    g.track[2] = { part: 3, state: 'missing' };
    setup([g]);
    expect(screen.getByText('Part 3 missing')).toBeTruthy();
  });

  test('Replay on part 1 sends study with its source', async () => {
    const { onaction, user } = setup([group()]);
    await user.click(screen.getByRole('button', { name: 'Replay' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'study', source: 'p1.json' });
  });

  test('Resume import (2 of 3) opens the import view', async () => {
    const { onaction, user } = setup([], { have: 2, of: 3 });
    await user.click(screen.getByRole('button', { name: 'Resume import (2 of 3)' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'import' });
  });
});

describe('Share…', () => {
  test('a file row sends share with its source', async () => {
    const { onaction, user } = setup([row({ source: 'b.json', title: 'B', canShare: true })]);
    await user.click(within(screen.getByRole('article', { name: 'B' })).getByRole('button', { name: 'Share…' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'share', source: 'b.json' });
  });

  test('no Share… on a row that can\'t be shared', () => {
    setup([row({ source: 'builtin:a', title: 'A', kind: 'builtin' })]);
    expect(screen.queryByRole('button', { name: 'Share…' })).toBeNull();
  });

  test('a series card sends share-series; its part rows have no Share…', async () => {
    const g: SeriesGroup = {
      kind: 'series', id: 's1', title: 'Solar system', of: 2, active: false, canShare: true,
      track: [{ part: 1, state: 'open' }, { part: 2, state: 'locked' }],
      parts: [
        { kind: 'part', row: row({ source: 'p1.json', title: 'P1', part: 1, canShare: true }) },
        { kind: 'part', row: row({ source: 'p2.json', title: 'P2', part: 2, canShare: true }) },
      ],
    };
    const { onaction, user } = setup([g]);
    const shares = within(screen.getByRole('article', { name: 'Solar system' })).getAllByRole('button', { name: 'Share…' });
    expect(shares).toHaveLength(1);
    await user.click(shares[0]);
    expect(onaction).toHaveBeenCalledWith({ kind: 'share-series', id: 's1' });
  });
});

describe('card header: share icon and ⋯ menu', () => {
  test('bottom row has no Reset, Remove or Share', () => {
    setup([row({ source: 'a', title: 'A', results: 'seen', canUnload: true, canReset: true, canRemove: true, canShare: true })]);
    const card = screen.getByRole('article', { name: 'A' });
    const head = within(card).getByRole('heading', { name: 'A' }).parentElement!;
    expect(within(head).getByRole('button', { name: 'Share…' })).toBeTruthy();
    expect(within(head).getByRole('button', { name: 'More actions' })).toBeTruthy();
    const outside = within(card).getAllByRole('button').filter((b) => !head.contains(b)).map((b) => b.textContent?.trim());
    expect(outside).toEqual(['Study this', 'Results', 'Unload']);
  });

  test('one menu open at a time', async () => {
    const { user } = setup([row({ source: 'a', title: 'A', canReset: true }), row({ source: 'b', title: 'B', canReset: true })]);
    const a = screen.getByRole('article', { name: 'A' });
    const b = screen.getByRole('article', { name: 'B' });
    await user.click(within(a).getByRole('button', { name: 'More actions' }));
    expect(within(a).getByRole('group', { name: 'More actions' })).toBeTruthy();
    await user.click(within(b).getByRole('button', { name: 'More actions' }));
    expect(within(a).queryByRole('group', { name: 'More actions' })).toBeNull();
    expect(within(b).getByRole('group', { name: 'More actions' })).toBeTruthy();
  });

  test('clicking ⋯ again closes its menu', async () => {
    const { user } = setup([row({ source: 'a', title: 'A', canReset: true })]);
    const a = screen.getByRole('article', { name: 'A' });
    await user.click(within(a).getByRole('button', { name: 'More actions' }));
    await user.click(within(a).getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
  });

  test('menu closes after picking and after any action', async () => {
    const { user } = setup([row({ source: 'a', title: 'A', canReset: true })]);
    const a = screen.getByRole('article', { name: 'A' });
    await pick(user, a, 'Reset progress…');
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
    await user.click(within(a).getByRole('button', { name: 'Cancel' }));
    await user.click(within(a).getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Rescan' }));
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
  });

  test('menu disappears when its items go', async () => {
    const { user, rerender } = setup([row({ source: 'a', title: 'A', canReset: true })]);
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await rerender([row({ source: 'a', title: 'A', canReset: false })]);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
    // Items coming back later don't reopen a stale menu.
    await rerender([row({ source: 'a', title: 'A', canReset: true })]);
    expect(screen.queryByRole('group', { name: 'More actions' })).toBeNull();
  });

  test('a series card has a share icon and no ⋯ of its own; parts with canReset have ⋯', async () => {
    const g: SeriesGroup = {
      kind: 'series', id: 's1', title: 'Solar system', of: 2, active: false, canShare: true,
      track: [{ part: 1, state: 'open' }, { part: 2, state: 'locked' }],
      parts: [
        { kind: 'part', row: row({ source: 'p1.json', title: 'P1', part: 1, canShare: true, canReset: true }) },
        { kind: 'part', row: row({ source: 'p2.json', title: 'P2', part: 2, canShare: true }) },
      ],
    };
    const { onaction, user } = setup([g]);
    const card = screen.getByRole('article', { name: 'Solar system' });
    const head = within(card).getByRole('heading', { name: 'Solar system' }).parentElement!;
    expect(within(head).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(within(card).getAllByRole('button', { name: 'More actions' })).toHaveLength(1);
    await pick(user, card, 'Reset progress…');
    await user.click(within(card).getByRole('button', { name: 'Yes' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'reset', source: 'p1.json' });
  });
});
