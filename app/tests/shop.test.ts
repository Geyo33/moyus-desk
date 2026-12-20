import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import { addDevPoints, balance } from '../src/lib/rewards/ledger';
import * as shop from '../src/lib/shop/shop';
import { loadSettings } from '../src/lib/settings';

const now = new Date(2026, 11, 6, 10);
const later = new Date(2026, 11, 6, 11);
let db: Db;

const walletRows = () => db.select<{ delta: number; reason: string; item_id: string | null }>('select delta, reason, item_id from wallet order by id');
const own = (id: string, at = now, equipped = 0) =>
  db.execute('insert into inventory (item_id, owned_at, equipped) values ($1, $2, $3)', [id, at.toISOString(), equipped]);

beforeEach(() => {
  db = openTestDb();
});

describe('buyItem', () => {
  test('100 ★ → beanie ok, balance 50, owned and worn', async () => {
    await addDevPoints(db, 100, now);
    expect(await shop.buyItem(db, 'beanie', now)).toBe('ok');
    expect(await balance(db)).toBe(50);
    expect((await shop.ownedItems(db)).map((o) => o.itemId)).toEqual(['beanie']);
    expect(await shop.wornItems(db)).toEqual({ head: 'beanie' });
    expect((await walletRows())[1]).toEqual({ delta: -50, reason: 'buy', item_id: 'beanie' });
  });

  test('buy twice → second is owned, one buy row', async () => {
    await addDevPoints(db, 200, now);
    await shop.buyItem(db, 'beanie', now);
    expect(await shop.buyItem(db, 'beanie', now)).toBe('owned');
    expect((await walletRows()).filter((r) => r.reason === 'buy')).toHaveLength(1);
  });

  test('poor: 40 ★ → poor, no rows', async () => {
    await addDevPoints(db, 40, now);
    expect(await shop.buyItem(db, 'beanie', now)).toBe('poor');
    expect(await walletRows()).toHaveLength(1);
    expect(await shop.ownedItems(db)).toEqual([]);
  });

  test('poor after spending', async () => {
    await addDevPoints(db, 100, now);
    expect(await shop.buyItem(db, 'room_worn', now)).toBe('ok');
    expect(await shop.buyItem(db, 'beanie', now)).toBe('poor');
    expect(await balance(db)).toBe(20);
  });

  test('not for sale: milestone, soon, an old test item, unknown', async () => {
    await addDevPoints(db, 1000, now);
    for (const id of ['grad_cap', 'ms_perfect', 'ms_passed_10', 'test_glasses', 'nope']) expect(await shop.buyItem(db, id, now)).toBe('not-for-sale');
    expect(await balance(db)).toBe(1000);
  });
});

describe('setWorn and wornItems', () => {
  test('one per slot; null takes off', async () => {
    await own('beanie');
    await own('grad_cap');
    await shop.setWorn(db, 'head', 'beanie');
    await shop.setWorn(db, 'head', 'grad_cap');
    expect(await shop.wornItems(db)).toEqual({ head: 'grad_cap' });
    await shop.setWorn(db, 'head', null);
    expect(await shop.wornItems(db)).toEqual({});
  });

  test('an unowned id changes nothing', async () => {
    await own('beanie', now, 1);
    await shop.setWorn(db, 'head', 'grad_cap');
    expect(await shop.wornItems(db)).toEqual({ head: 'beanie' });
  });

  test('ignores ids not in the catalog (an old test item, still worn)', async () => {
    await own('test_hair', now, 1);
    await own('hair_bob', now, 1);
    expect(await shop.wornItems(db)).toEqual({ hair: 'hair_bob' });
  });
});

test('repairPurchases: a buy row without inventory becomes owned; twice is safe', async () => {
  await db.execute("insert into wallet (delta, reason, item_id, at) values (-50, 'buy', 'beanie', 'x')");
  await shop.repairPurchases(db, now);
  await shop.repairPurchases(db, now);
  expect((await shop.ownedItems(db)).map((o) => o.itemId)).toEqual(['beanie']);
});

describe('new unlocks', () => {
  test('milestone item after seenAt is new; a bought item never is', async () => {
    await own('grad_cap', later);
    await own('beanie', later);
    const owned = await shop.ownedItems(db);
    expect(shop.newItemIds(owned, now.toISOString())).toEqual(['grad_cap']);
    expect(shop.newItemIds(owned, later.toISOString())).toEqual([]);
    expect(await shop.hasNewUnlocks(db, now.toISOString())).toBe(true);
    expect(await shop.hasNewUnlocks(db, later.toISOString())).toBe(false);
  });

  test('seenAt null → every owned milestone item is new', async () => {
    await own('grad_cap');
    await own('beanie');
    expect(shop.newItemIds(await shop.ownedItems(db), null)).toEqual(['grad_cap']);
  });

  test('seenAt round-trips and settings still load', async () => {
    expect(await shop.getSeenAt(db)).toBeNull();
    await shop.setSeenAt(db, later);
    expect(await shop.getSeenAt(db)).toBe(later.toISOString());
    await expect(loadSettings(db)).resolves.toBeTruthy();
  });
});
