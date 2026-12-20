// Milestones and the exclusive item each unlocks (game-design spec § Rewards and shop).
// Item ids are stored in `inventory`: never rename them.

export type MilestoneRule = { kind: 'passed'; need: number } | { kind: 'perfect' } | { kind: 'days'; need: number } | { kind: 'series' };
export type Milestone = { id: string; itemId: string; name: string; rule: MilestoneRule };

export const MILESTONES: readonly Milestone[] = [
  { id: 'first_pass', itemId: 'grad_cap', name: 'Grad cap', rule: { kind: 'passed', need: 1 } },
  { id: 'first_perfect', itemId: 'ms_perfect', name: 'Star glasses', rule: { kind: 'perfect' } },
  { id: 'passed_5', itemId: 'ms_passed_5', name: 'School blazer', rule: { kind: 'passed', need: 5 } },
  { id: 'passed_10', itemId: 'ms_passed_10', name: 'Desk cat', rule: { kind: 'passed', need: 10 } },
  { id: 'passed_25', itemId: 'ms_passed_25', name: 'Night library', rule: { kind: 'passed', need: 25 } },
  { id: 'days_7', itemId: 'ms_days_7', name: 'Desk plant', rule: { kind: 'days', need: 7 } },
  // Every part of one series passed in a round that paid points.
  { id: 'series_done', itemId: 'book_stack', name: 'Book stack', rule: { kind: 'series' } },
];

export const milestoneName = (id: string): string | null => MILESTONES.find((m) => m.id === id)?.name ?? null;
