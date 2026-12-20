// What is remembered about updates: one row in `settings`, owned by the companion window. Apart
// from Settings on purpose: the panel sends those back whole, which could undo a change made here.
import { UPDATE_EVERY_MS } from '../config';
import type { Db } from '../db/db';

const KEY = 'updates';

export type UpdateState = {
  /** Check automatically. */
  weekly: boolean;
  /** The person saw the Welcome tick or answered the bubble; no automatic check before that. */
  told: boolean;
  /** Last check that worked (ms epoch). */
  lastCheck: number | null;
  /** A newer version seen by a check. */
  found: string | null;
};

const PLAIN = /^\d+\.\d+\.\d+$/;

export async function loadUpdateState(db: Db): Promise<UpdateState> {
  const [row] = await db.select<{ value: string }>('select value from settings where key = $1', [KEY]);
  let raw: Record<string, unknown> = {};
  try {
    raw = Object(JSON.parse(row?.value ?? '{}'));
  } catch {
    // keep the defaults
  }
  const { weekly, told, lastCheck, found } = raw;
  return {
    weekly: typeof weekly === 'boolean' ? weekly : true,
    told: told === true,
    lastCheck: typeof lastCheck === 'number' && Number.isFinite(lastCheck) ? lastCheck : null,
    found: typeof found === 'string' && PLAIN.test(found) ? found : null,
  };
}

export async function saveUpdateState(db: Db, s: UpdateState): Promise<void> {
  await db.execute(
    'insert into settings (key, value) values ($1, $2) on conflict(key) do update set value = excluded.value',
    [KEY, JSON.stringify(s)],
  );
}

/** Whether version a is later than b. Only plain `1.2.3` versions count; anything else is never newer. */
export function isNewer(a: string, b: string): boolean {
  if (!PLAIN.test(a) || !PLAIN.test(b)) return false;
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Whether an automatic check should run now. A last check in the future means the clock was corrected. */
export function checkDue(s: UpdateState, now: number): boolean {
  if (!s.told || !s.weekly) return false;
  return s.lastCheck === null || s.lastCheck > now || now - s.lastCheck >= UPDATE_EVERY_MS;
}
