// What the Wardrobe view shows (game-design spec § Rewards and shop). Pure: the controller gathers the inputs.
import { SLOTS, type Slot } from '../companion/items';
import { MILESTONES, type MilestoneRule } from '../rewards/milestones';
import { CATALOG, type CatalogItem } from './catalog';
import type { Owned, Worn } from './shop';

export type CardState =
  | { kind: 'worn' }
  | { kind: 'wear' }
  | { kind: 'buy'; price: number; affordable: boolean }
  | { kind: 'locked'; goal: string }
  /** No art yet; `unlocked` when a milestone already granted it. */
  | { kind: 'soon'; unlocked?: true };
export type Card = { id: string; name: string; slot: Slot; state: CardState; isNew: boolean };
export type Goal = {
  itemId: string; name: string; text: string; done: boolean; have: number; need: number;
  /** Shown instead of the bar and count ("No series yet"). */
  note?: string;
};
export type WardrobePayload = {
  balance: number;
  slots: Record<Slot, Card[]>;
  goals: Goal[];
  /** The item being tried on, if any. */
  trying: string | null;
  message?: string;
};
export type Counts = { passed: number; perfect: number; days: number; series: { have: number; need: number } };

export function goalText(rule: MilestoneRule): string {
  if (rule.kind === 'perfect') return 'Get a perfect score';
  if (rule.kind === 'days') return `Help on ${rule.need} days`;
  if (rule.kind === 'series') return 'Finish a whole series';
  return rule.need === 1 ? 'Pass an exam' : `Pass ${rule.need} exams`;
}

function progress(rule: MilestoneRule, c: Counts): { have: number; need: number } {
  if (rule.kind === 'series') return { have: Math.min(c.series.have, c.series.need), need: c.series.need };
  const [have, need] = rule.kind === 'perfect' ? [c.perfect, 1] : [rule.kind === 'days' ? c.days : c.passed, rule.need];
  return { have: Math.min(have, need), need };
}

export function buildWardrobe(i: {
  balance: number;
  owned: Owned[];
  worn: Worn;
  newIds: string[];
  counts: Counts;
  trying: string | null;
  message?: string;
}): WardrobePayload {
  const owned = new Set(i.owned.map((o) => o.itemId));
  const fresh = new Set(i.newIds);
  const state = (item: CatalogItem): CardState => {
    if (item.status === 'soon') return owned.has(item.id) ? { kind: 'soon', unlocked: true } : { kind: 'soon' };
    if (owned.has(item.id)) return i.worn[item.slot] === item.id ? { kind: 'worn' } : { kind: 'wear' };
    const m = item.milestone ? MILESTONES.find((x) => x.id === item.milestone) : undefined;
    if (m) return { kind: 'locked', goal: goalText(m.rule) };
    return { kind: 'buy', price: item.price, affordable: i.balance >= item.price };
  };
  const order = (a: CatalogItem, b: CatalogItem) =>
    Number(a.status === 'soon') - Number(b.status === 'soon') || a.price - b.price || a.name.localeCompare(b.name);
  const items = [...CATALOG].sort(order);
  const slots = Object.fromEntries(
    SLOTS.map((slot) => [
      slot,
      items.filter((it) => it.slot === slot).map((it) => ({ id: it.id, name: it.name, slot, state: state(it), isNew: fresh.has(it.id) })),
    ]),
  ) as Record<Slot, Card[]>;
  const goals = MILESTONES.map((m) => ({
    itemId: m.itemId, name: m.name, text: goalText(m.rule), done: owned.has(m.itemId), ...progress(m.rule, i.counts),
    ...(m.rule.kind === 'series' && i.counts.series.need < 2 ? { note: 'No series yet' } : {}),
  }));
  return { balance: i.balance, slots, goals, trying: i.trying, ...(i.message ? { message: i.message } : {}) };
}
