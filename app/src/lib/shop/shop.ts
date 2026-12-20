// Buying and wearing (game-design spec § Rewards and shop). Balance is the ledger sum; a purchase is one negative
// wallet row with item_id. No transactions: a crash between the wallet row and the inventory row is
// repaired at launch (repairPurchases), and a wallet row alone already counts as owned.
import type { Db } from '../db/db';
import type { Slot } from '../companion/items';
import { balance } from '../rewards/ledger';
import { MILESTONES } from '../rewards/milestones';
import { forSale, itemById } from './catalog';

export type Worn = Partial<Record<Slot, string>>;
export type Owned = { itemId: string; ownedAt: string; equipped: boolean };
export type BuyResult = 'ok' | 'owned' | 'poor' | 'not-for-sale';

const SEEN_KEY = 'wardrobe_seen_at';

export async function ownedItems(db: Db): Promise<Owned[]> {
  const rows = await db.select<{ item_id: string; owned_at: string; equipped: number }>(
    'select item_id, owned_at, equipped from inventory order by owned_at, item_id',
  );
  return rows.map((r) => ({ itemId: r.item_id, ownedAt: r.owned_at, equipped: Number(r.equipped) === 1 }));
}

/** Equipped catalog items by slot (an id the catalog doesn't know is skipped). */
export async function wornItems(db: Db): Promise<Worn> {
  const worn: Worn = {};
  for (const o of await ownedItems(db)) {
    const item = o.equipped ? itemById(o.itemId) : undefined;
    if (item) worn[item.slot] = item.id;
  }
  return worn;
}

/** Wears an owned item in its slot (taking off the slot's other items); null takes the slot off. */
export async function setWorn(db: Db, slot: Slot, id: string | null): Promise<void> {
  if (id !== null) {
    const owned = await db.select('select 1 from inventory where item_id = $1', [id]);
    if (!owned.length || itemById(id)?.slot !== slot) return;
  }
  const ids = (await ownedItems(db)).filter((o) => itemById(o.itemId)?.slot === slot).map((o) => o.itemId);
  for (const other of ids) await db.execute('update inventory set equipped = $1 where item_id = $2', [other === id ? 1 : 0, other]);
}

export async function buyItem(db: Db, id: string, now: Date): Promise<BuyResult> {
  const item = itemById(id);
  if (!item || !forSale(item)) return 'not-for-sale';
  const had = await db.select(
    'select 1 from inventory where item_id = $1 union all select 1 from wallet where item_id = $1',
    [id],
  );
  if (had.length) return 'owned';
  if ((await balance(db)) < item.price) return 'poor';
  const at = now.toISOString();
  await db.execute("insert into wallet (delta, reason, item_id, at) values ($1, 'buy', $2, $3)", [-item.price, id, at]);
  await db.execute('insert or ignore into inventory (item_id, owned_at, equipped) values ($1, $2, 0)', [id, at]);
  await setWorn(db, item.slot, id);
  return 'ok';
}

/** Launch repair: a buy row whose inventory row was never written. */
export async function repairPurchases(db: Db, now: Date): Promise<void> {
  await db.execute(
    `insert or ignore into inventory (item_id, owned_at, equipped)
     select item_id, $1, 0 from wallet where item_id is not null`,
    [now.toISOString()],
  );
}

export async function getSeenAt(db: Db): Promise<string | null> {
  const [r] = await db.select<{ value: string }>('select value from settings where key = $1', [SEEN_KEY]);
  if (!r) return null;
  try {
    const v = JSON.parse(r.value);
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

export async function setSeenAt(db: Db, at: Date): Promise<void> {
  await db.execute(
    'insert into settings (key, value) values ($1, $2) on conflict(key) do update set value = excluded.value',
    [SEEN_KEY, JSON.stringify(at.toISOString())],
  );
}

const MILESTONE_ITEMS = new Set(MILESTONES.map((m) => m.itemId));

/** Milestone items unlocked after the Wardrobe was last opened (bought items are never new). */
export function newItemIds(owned: Owned[], seenAt: string | null): string[] {
  return owned.filter((o) => MILESTONE_ITEMS.has(o.itemId) && (seenAt === null || o.ownedAt > seenAt)).map((o) => o.itemId);
}

export async function hasNewUnlocks(db: Db, seenAt: string | null): Promise<boolean> {
  return newItemIds(await ownedItems(db), seenAt).length > 0;
}
