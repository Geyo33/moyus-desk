// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import WardrobeView from '../src/lib/panel/WardrobeView.svelte';
import { buildWardrobe, type WardrobePayload } from '../src/lib/shop/wardrobe';
import type { ItemInfo } from '../src/lib/companion/items';

const at = '2026-12-06T10:00:00.000Z';
const items = {
  beanie: { slot: 'head', image: 'items/beanie.png', w: 31, h: 19, pivot: { x: 14, y: 11 } },
  grad_cap: { slot: 'head', image: 'items/grad_cap.png', w: 36, h: 14, pivot: { x: 17, y: 7 } },
  round_glasses: { slot: 'face', image: 'items/round_glasses.png', w: 26, h: 20, pivot: { x: 17, y: 0 } },
  tshirt: { slot: 'outfit', image: 'items/tshirt.png', w: 17, h: 12, pivot: { x: 9, y: 0 }, sleeves: ['#6cbf74', '#6cbf74', '#4aa8a6'] },
} as Record<string, ItemInfo>;

function setup(over: Partial<Parameters<typeof buildWardrobe>[0]> = {}) {
  const payload: WardrobePayload = buildWardrobe({
    balance: 50, owned: [], worn: {}, newIds: [], counts: { passed: 3, perfect: 0, days: 2, series: { have: 0, need: 1 } }, trying: null, ...over,
  });
  const onaction = vi.fn();
  const r = render(WardrobeView, { props: { payload, items, onaction } });
  return { onaction, user: userEvent.setup(), ...r };
}
const cardOf = (name: string) => screen.getByRole('button', { name: `Try on ${name}` }).closest('.card') as HTMLElement;

describe('WardrobeView', () => {
  test('header shows the balance; Head is open first', () => {
    setup();
    expect(document.querySelector('.balance')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('★ 50');
    expect(screen.getByRole('button', { name: 'Try on Beanie' })).toBeTruthy();
  });

  test('clicking a thumbnail tries it on', async () => {
    const { onaction, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Try on Beanie' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'try', id: 'beanie' });
  });

  test('Buy needs two clicks and buys once', async () => {
    const { onaction, user } = setup();
    await user.click(within(cardOf('Beanie')).getByRole('button', { name: 'Buy 50 ★' }));
    expect(onaction).not.toHaveBeenCalled();
    await user.click(within(cardOf('Beanie')).getByRole('button', { name: 'Sure? 50 ★' }));
    expect(onaction).toHaveBeenCalledExactlyOnceWith({ kind: 'buy', id: 'beanie' });
  });

  test('a double-click on Buy does not buy', async () => {
    const { onaction, user } = setup();
    await user.dblClick(within(cardOf('Beanie')).getByRole('button', { name: 'Buy 50 ★' }));
    expect(onaction).not.toHaveBeenCalled();
    expect(within(cardOf('Beanie')).getByRole('button', { name: 'Sure? 50 ★' })).toBeTruthy();
  });

  test('clicking another card resets the confirm', async () => {
    const { user } = setup();
    await user.click(within(cardOf('Beanie')).getByRole('button', { name: 'Buy 50 ★' }));
    await user.click(screen.getByRole('button', { name: 'Try on Grad cap' }));
    expect(within(cardOf('Beanie')).getByRole('button', { name: 'Buy 50 ★' })).toBeTruthy();
  });

  test('Worn takes off; Wear wears', async () => {
    const { onaction, user } = setup({ owned: [{ itemId: 'beanie', ownedAt: at, equipped: true }, { itemId: 'grad_cap', ownedAt: at, equipped: false }], worn: { head: 'beanie' } });
    await user.click(within(cardOf('Beanie')).getByRole('button', { name: 'Worn' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'takeOff', slot: 'head' });
    await user.click(within(cardOf('Grad cap')).getByRole('button', { name: 'Wear' }));
    expect(onaction).toHaveBeenLastCalledWith({ kind: 'wear', id: 'grad_cap' });
  });

  test('unaffordable: buy disabled, thumbnail still tries', async () => {
    const { onaction, user } = setup({ balance: 10 });
    expect((within(cardOf('Beanie')).getByRole('button', { name: 'Buy 50 ★' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Try on Beanie' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'try', id: 'beanie' });
  });

  test('locked shows its goal; coming soon has no try button', async () => {
    const { user } = setup();
    expect(within(cardOf('Grad cap')).getByText(/Pass an exam/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Desk right' }));
    expect(screen.getByRole('button', { name: 'Try on Mug' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try on (Tea set|Laptop)/ })).toBeNull();
  });

  test('coming-soon ideas sit in one "More items soon" box after the cards', async () => {
    const { user } = setup();
    const box = () => document.querySelector('.more') as HTMLElement;
    expect(within(box()).getByText('More items soon')).toBeTruthy();
    expect(box().textContent).toContain('Headband · Bucket hat · Beret · Cat-ear headphones');
    expect(document.querySelectorAll('.card')).toHaveLength(4);
    expect(document.querySelector('.cards')!.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Desk right' }));
    expect(document.querySelectorAll('.card')).toHaveLength(2); // desk cat and mug
    expect(box().textContent).toContain('Tea set');
    expect(box().querySelector('.ghost')).toBeNull(); // the faded placeholder is only for a slot with no cards
  });

  test('an unlocked coming-soon item shows as unlocked and new in the box', async () => {
    const { user } = setup({ owned: [{ itemId: 'tea_set', ownedAt: at, equipped: false }], newIds: ['tea_set'] });
    await user.click(screen.getByRole('button', { name: 'Desk right' }));
    const cat = within(document.querySelector('.more') as HTMLElement).getByText(/Tea set/);
    expect(cat.textContent).toContain('unlocked');
    expect(cat.querySelector('.new')).toBeTruthy();
  });

  test('Outfit opens even when an outfit repeats a sleeve colour (T-shirt)', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Outfit' }));
    expect(screen.getByRole('button', { name: 'Try on T-shirt' })).toBeTruthy();
    expect(cardOf('T-shirt').querySelectorAll('.chips span')).toHaveLength(3);
  });

  test('a looping item thumbnail shows one frame: strip image clipped to the frame box', async () => {
    const looping = { ...items, pencil_cup: { slot: 'deskDecor', image: 'items/pencil_cup.png', w: 10, h: 8, pivot: { x: 5, y: 7 }, frames: [100, 100, 100] } } as Record<string, ItemInfo>;
    const payload = buildWardrobe({ balance: 50, owned: [], worn: {}, newIds: [], counts: { passed: 3, perfect: 0, days: 2, series: { have: 0, need: 1 } }, trying: null });
    const user = userEvent.setup();
    render(WardrobeView, { props: { payload, items: looping, onaction: vi.fn() } });
    await user.click(screen.getByRole('button', { name: 'Desk left' }));
    const box = cardOf('Pencil cup').querySelector('.parts') as HTMLElement;
    const img = box.querySelector('img') as HTMLImageElement;
    expect(parseFloat(img.style.width) / parseFloat(box.style.width)).toBe(3);
  });

  test('side list switches slot', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Face' }));
    expect(screen.getByRole('button', { name: 'Try on Round glasses' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try on Beanie' })).toBeNull();
  });

  test('Goals shows progress and done', async () => {
    const { user } = setup({ owned: [{ itemId: 'grad_cap', ownedAt: at, equipped: false }] });
    await user.click(screen.getByRole('button', { name: 'Goals' }));
    expect(screen.getByText('3/5')).toBeTruthy();
    expect(screen.getByText('2/7')).toBeTruthy();
    expect(screen.getByText('✓')).toBeTruthy();
  });

  test('Goals: no series yet shows a line instead of 0/1', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Goals' }));
    const li = screen.getByText('Book stack').closest('li') as HTMLElement;
    expect(within(li).getByText('No series yet')).toBeTruthy();
    expect(within(li).queryByText('0/1')).toBeNull();
    expect(li.querySelector('.bar')).toBeNull();
  });

  test('Goals: a started series shows its parts', async () => {
    const { user } = setup({ counts: { passed: 3, perfect: 0, days: 2, series: { have: 1, need: 3 } } });
    await user.click(screen.getByRole('button', { name: 'Goals' }));
    const li = screen.getByText('Book stack').closest('li') as HTMLElement;
    expect(within(li).getByText('1/3')).toBeTruthy();
  });

  test('footer: Trying on … Put back', async () => {
    const { onaction, user } = setup({ trying: 'beanie' });
    expect(screen.getByText('Trying on: Beanie')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Put back' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'putBack' });
  });

  test('a message shows; new items are marked', () => {
    setup({ message: 'Not enough ★ yet.', owned: [{ itemId: 'grad_cap', ownedAt: at, equipped: false }], newIds: ['grad_cap'] });
    expect(screen.getByText('Not enough ★ yet.')).toBeTruthy();
    expect(within(cardOf('Grad cap')).getByText('new')).toBeTruthy();
  });
});
