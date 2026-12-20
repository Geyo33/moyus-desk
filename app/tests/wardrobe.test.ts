import { describe, expect, test } from 'vitest';
import { buildWardrobe, goalText, type WardrobePayload } from '../src/lib/shop/wardrobe';
import type { Owned } from '../src/lib/shop/shop';

const at = '2026-12-06T10:00:00.000Z';
const own = (itemId: string, equipped = false): Owned => ({ itemId, ownedAt: at, equipped });
const base = { balance: 0, owned: [] as Owned[], worn: {}, newIds: [] as string[], counts: { passed: 0, perfect: 0, days: 0, series: { have: 0, need: 1 } }, trying: null };
const card = (p: WardrobePayload, id: string) => Object.values(p.slots).flat().find((c) => c.id === id);

describe('buildWardrobe', () => {
  test('an owned and worn id the catalog no longer has (an old test item) gets no card', () => {
    const p = buildWardrobe({ ...base, owned: [own('test_hair', true)], worn: { hair: 'test_hair' } });
    expect(card(p, 'test_hair')).toBeUndefined();
    expect(p.slots.hair.filter((c) => c.state.kind !== 'soon').map((c) => c.id)).toEqual(['hair_crop', 'hair_bob', 'hair_fluffy', 'hair_ponytail']);
  });

  test('states: worn, wear, buy affordable or not, locked, soon even when owned', () => {
    const p = buildWardrobe({ ...base, balance: 50, owned: [own('beanie', true), own('tea_set')], worn: { head: 'beanie' } });
    expect(card(p, 'beanie')!.state).toEqual({ kind: 'worn' });
    expect(card(p, 'grad_cap')!.state).toEqual({ kind: 'locked', goal: 'Pass an exam' });
    expect(card(p, 'tea_set')!.state).toEqual({ kind: 'soon', unlocked: true });
    expect(card(p, 'laptop')!.state).toEqual({ kind: 'soon' });
    const q = buildWardrobe({ ...base, balance: 50, owned: [own('beanie')] });
    expect(card(q, 'beanie')!.state).toEqual({ kind: 'wear' });
    const d = buildWardrobe({ ...base, balance: 55 });
    expect(card(d, 'hair_crop')!.state).toEqual({ kind: 'buy', price: 55, affordable: true });
    expect(card(d, 'room_worn')!.state).toEqual({ kind: 'buy', price: 80, affordable: false });
  });

  test('sort by price, soon last', () => {
    const p = buildWardrobe({ ...base });
    expect(p.slots.head.map((c) => c.id)).toEqual(['beanie', 'ball_cap', 'grad_cap', 'headphones', 'headband', 'bucket_hat', 'beret', 'cat_headphones']);
    expect(p.slots.face.map((c) => c.id)).toEqual(['round_glasses', 'ms_perfect', 'blush_stickers', 'square_glasses', 'freckles', 'sunglasses', 'monocle']);
  });

  test('goals: progress, perfect 0/1, done when owned, have capped', () => {
    const p = buildWardrobe({ ...base, owned: [own('grad_cap')], counts: { passed: 3, perfect: 0, days: 9, series: { have: 1, need: 2 } } });
    const g = Object.fromEntries(p.goals.map((x) => [x.itemId, x]));
    expect(p.goals.map((x) => x.itemId)).toEqual(['grad_cap', 'ms_perfect', 'ms_passed_5', 'ms_passed_10', 'ms_passed_25', 'ms_days_7', 'book_stack']);
    expect(g.book_stack).toMatchObject({ done: false, have: 1, need: 2, text: 'Finish a whole series', name: 'Book stack' });
    expect(g.grad_cap.done).toBe(true);
    expect(g.ms_passed_5).toMatchObject({ done: false, have: 3, need: 5, text: 'Pass 5 exams', name: 'School blazer' });
    expect(g.ms_perfect).toMatchObject({ have: 0, need: 1 });
    expect(g.ms_days_7).toMatchObject({ have: 7, need: 7, done: false });
  });

  test('isNew from newIds; trying and message pass through', () => {
    const p = buildWardrobe({ ...base, owned: [own('grad_cap')], newIds: ['grad_cap'], trying: 'beanie', message: 'hi' });
    expect(card(p, 'grad_cap')!.isNew).toBe(true);
    expect(card(p, 'beanie')!.isNew).toBe(false);
    expect(p.trying).toBe('beanie');
    expect(p.message).toBe('hi');
  });

  test('goalText', () => {
    expect(goalText({ kind: 'passed', need: 1 })).toBe('Pass an exam');
    expect(goalText({ kind: 'passed', need: 10 })).toBe('Pass 10 exams');
    expect(goalText({ kind: 'perfect' })).toBe('Get a perfect score');
    expect(goalText({ kind: 'days', need: 7 })).toBe('Help on 7 days');
  });
});
