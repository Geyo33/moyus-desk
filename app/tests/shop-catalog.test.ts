import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { CATALOG, forSale, itemById, type Tier } from '../src/lib/shop/catalog';
import { MILESTONES } from '../src/lib/rewards/milestones';
import { SLOTS } from '../src/lib/companion/items';

const sprites: Record<string, { slot: string }> = JSON.parse(readFileSync(new URL('../static/sprites/items.json', import.meta.url), 'utf8'));
const RANGE: Record<Tier, [number, number]> = { simple: [50, 80], nice: [150, 250], fancy: [350, 500] };

describe('catalog', () => {
  test('ids unique', () => {
    expect(new Set(CATALOG.map((i) => i.id)).size).toBe(CATALOG.length);
  });

  test('every ready item is in items.json with the same slot', () => {
    for (const i of CATALOG.filter((i) => i.status === 'ready')) expect(sprites[i.id]?.slot, i.id).toBe(i.slot);
  });

  test('every milestone item has a catalog item with that milestone and the same name', () => {
    for (const m of MILESTONES) {
      const i = itemById(m.itemId);
      expect(i?.milestone, m.id).toBe(m.id);
      expect(i?.name).toBe(m.name);
    }
  });

  test('every price sits in its tier range (milestone and coming-soon items too)', () => {
    for (const i of CATALOG) {
      const [lo, hi] = RANGE[i.tier];
      expect(i.price, i.id).toBeGreaterThanOrEqual(lo);
      expect(i.price, i.id).toBeLessThanOrEqual(hi);
    }
  });

  // Backgrounds sit at the top of each tier's range instead.
  test("each slot's cheapest for-sale simple item costs 50–60 (backgrounds: top of range)", () => {
    for (const slot of SLOTS.filter((s) => s !== 'background')) {
      const prices = CATALOG.filter((i) => i.slot === slot && i.tier === 'simple' && forSale(i)).map((i) => i.price);
      if (!prices.length) continue;
      expect(Math.min(...prices), slot).toBeGreaterThanOrEqual(50);
      expect(Math.min(...prices), slot).toBeLessThanOrEqual(60);
    }
  });

  test('desk right: mug and desk cat are ready; every ready desk action item has a moment', () => {
    expect([itemById('mug')!.status, itemById('ms_passed_10')!.status]).toEqual(['ready', 'ready']);
    const desk = sprites as Record<string, { slot: string; moment?: string }>;
    for (const it of CATALOG.filter((x) => x.slot === 'deskAction' && x.status === 'ready')) expect(desk[it.id]?.moment, it.id).toMatch(/^moment_/);
  });

  test('no test items; every drawn item (items.json) is in the catalog', () => {
    expect(CATALOG.filter((i) => i.id.startsWith('test_')).map((i) => i.id)).toEqual([]);
    for (const id of Object.keys(sprites)) expect(itemById(id)?.status, id).toBe('ready');
  });

  test('idea list: at least 20 coming-soon items, in every slot', () => {
    const soon = CATALOG.filter((i) => i.status === 'soon');
    expect(soon.length).toBeGreaterThanOrEqual(20);
    for (const slot of SLOTS) expect(soon.some((i) => i.slot === slot), slot).toBe(true);
  });

  test('forSale: drawn and not a milestone item', () => {
    expect(forSale(itemById('grad_cap')!)).toBe(false);
    expect(forSale(itemById('beanie')!)).toBe(true);
    expect(forSale(itemById('ms_perfect')!)).toBe(false);
    expect(forSale(itemById('ms_passed_10')!)).toBe(false);
  });
});
