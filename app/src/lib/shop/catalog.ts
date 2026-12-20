// The item catalog (game-design spec § Rewards and shop). Ids are stored in `inventory` and `wallet`: never rename them.
// Tiers set price and sort order; they never show in the UI. A milestone item's price is only a sort key.
import type { Slot } from '../companion/items';

export type Tier = 'simple' | 'nice' | 'fancy';
export type CatalogItem = {
  id: string;
  slot: Slot;
  tier: Tier;
  price: number;
  name: string;
  /** The milestone that unlocks it (not for sale). */
  milestone?: string;
  /** `soon`: no art yet, shown as "coming soon" (the idea list). */
  status: 'ready' | 'soon';
};

/** Slot names as the Wardrobe shows them. */
export const SLOT_LABEL: Record<Slot, string> = {
  head: 'Head', hair: 'Hair', face: 'Face', outfit: 'Outfit', deskDecor: 'Desk left', deskAction: 'Desk right', background: 'Room',
};

export const CATALOG: readonly CatalogItem[] = [
  { id: 'beanie', slot: 'head', tier: 'simple', price: 50, name: 'Beanie', status: 'ready' },
  { id: 'ball_cap', slot: 'head', tier: 'simple', price: 60, name: 'Baseball cap', status: 'ready' },
  { id: 'headphones', slot: 'head', tier: 'nice', price: 200, name: 'Headphones', status: 'ready' },
  { id: 'grad_cap', slot: 'head', tier: 'nice', price: 150, name: 'Grad cap', milestone: 'first_pass', status: 'ready' },
  { id: 'hair_crop', slot: 'hair', tier: 'simple', price: 55, name: 'Short crop', status: 'ready' },
  { id: 'hair_bob', slot: 'hair', tier: 'simple', price: 60, name: 'Bob', status: 'ready' },
  { id: 'hair_fluffy', slot: 'hair', tier: 'nice', price: 180, name: 'Fluffy side part', status: 'ready' },
  { id: 'hair_ponytail', slot: 'hair', tier: 'nice', price: 200, name: 'Long ponytail', status: 'ready' },
  { id: 'round_glasses', slot: 'face', tier: 'simple', price: 50, name: 'Round glasses', status: 'ready' },
  { id: 'ms_perfect', slot: 'face', tier: 'simple', price: 60, name: 'Star glasses', milestone: 'first_perfect', status: 'ready' },
  { id: 'blush_stickers', slot: 'face', tier: 'nice', price: 150, name: 'Heart stickers', status: 'ready' },
  { id: 'square_glasses', slot: 'face', tier: 'nice', price: 160, name: 'Square glasses', status: 'ready' },
  { id: 'ms_passed_5', slot: 'outfit', tier: 'fancy', price: 400, name: 'School blazer', milestone: 'passed_5', status: 'ready' },
  { id: 'tshirt', slot: 'outfit', tier: 'simple', price: 60, name: 'T-shirt', status: 'ready' },
  { id: 'sweater', slot: 'outfit', tier: 'nice', price: 220, name: 'Knit sweater', status: 'ready' },
  { id: 'ms_passed_10', slot: 'deskAction', tier: 'nice', price: 200, name: 'Desk cat', milestone: 'passed_10', status: 'ready' },
  { id: 'mug', slot: 'deskAction', tier: 'simple', price: 50, name: 'Mug', status: 'ready' },
  { id: 'room_worn', slot: 'background', tier: 'simple', price: 80, name: 'Student room', status: 'ready' },
  { id: 'room_cozy', slot: 'background', tier: 'nice', price: 250, name: 'Cozy bedroom', status: 'ready' },
  { id: 'ms_passed_25', slot: 'background', tier: 'fancy', price: 500, name: 'Night library', milestone: 'passed_25', status: 'ready' },
  { id: 'pencil_cup', slot: 'deskDecor', tier: 'simple', price: 50, name: 'Pencil cup', status: 'ready' },
  { id: 'desk_lamp', slot: 'deskDecor', tier: 'nice', price: 180, name: 'Desk lamp', status: 'ready' },
  { id: 'ms_days_7', slot: 'deskDecor', tier: 'nice', price: 180, name: 'Desk plant', milestone: 'days_7', status: 'ready' },
  { id: 'book_stack', slot: 'deskDecor', tier: 'nice', price: 190, name: 'Book stack', milestone: 'series_done', status: 'ready' },

  // Idea list: no art yet. Ids are reserved once listed (they may end up in `inventory`).
  { id: 'bucket_hat', slot: 'head', tier: 'simple', price: 60, name: 'Bucket hat', status: 'soon' },
  { id: 'headband', slot: 'head', tier: 'simple', price: 50, name: 'Headband', status: 'soon' },
  { id: 'beret', slot: 'head', tier: 'nice', price: 170, name: 'Beret', status: 'soon' },
  { id: 'cat_headphones', slot: 'head', tier: 'nice', price: 230, name: 'Cat-ear headphones', status: 'soon' },
  { id: 'hair_spiky', slot: 'hair', tier: 'simple', price: 55, name: 'Spiky', status: 'soon' },
  { id: 'hair_long', slot: 'hair', tier: 'simple', price: 60, name: 'Long straight', status: 'soon' },
  { id: 'hair_curls', slot: 'hair', tier: 'nice', price: 190, name: 'Curls', status: 'soon' },
  { id: 'hair_buns', slot: 'hair', tier: 'nice', price: 210, name: 'Space buns', status: 'soon' },
  { id: 'freckles', slot: 'face', tier: 'simple', price: 50, name: 'Freckles', status: 'soon' },
  { id: 'sunglasses', slot: 'face', tier: 'nice', price: 170, name: 'Sunglasses', status: 'soon' },
  { id: 'monocle', slot: 'face', tier: 'fancy', price: 380, name: 'Monocle', status: 'soon' },
  { id: 'hoodie', slot: 'outfit', tier: 'simple', price: 70, name: 'Hoodie', status: 'soon' },
  { id: 'scarf', slot: 'outfit', tier: 'nice', price: 160, name: 'Scarf and coat', status: 'soon' },
  { id: 'cardigan', slot: 'outfit', tier: 'nice', price: 200, name: 'Cardigan', status: 'soon' },
  { id: 'lab_coat', slot: 'outfit', tier: 'fancy', price: 420, name: 'Lab coat', status: 'soon' },
  { id: 'alarm_clock', slot: 'deskDecor', tier: 'simple', price: 60, name: 'Alarm clock', status: 'soon' },
  { id: 'globe', slot: 'deskDecor', tier: 'nice', price: 200, name: 'Globe', status: 'soon' },
  { id: 'tea_set', slot: 'deskAction', tier: 'nice', price: 180, name: 'Tea set', status: 'soon' },
  { id: 'laptop', slot: 'deskAction', tier: 'nice', price: 240, name: 'Laptop', status: 'soon' },
  { id: 'room_classroom', slot: 'background', tier: 'simple', price: 80, name: 'Classroom', status: 'soon' },
  { id: 'room_cafe', slot: 'background', tier: 'nice', price: 250, name: 'Café', status: 'soon' },
  { id: 'room_rooftop', slot: 'background', tier: 'fancy', price: 450, name: 'Rooftop at night', status: 'soon' },
  { id: 'room_space', slot: 'background', tier: 'fancy', price: 500, name: 'Night sky', status: 'soon' },
];

export const itemById = (id: string): CatalogItem | undefined => CATALOG.find((i) => i.id === id);

/** Can be bought: drawn and not a milestone item. */
export const forSale = (item: CatalogItem): boolean => item.status === 'ready' && !item.milestone;
