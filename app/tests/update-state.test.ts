import { describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import { checkDue, isNewer, loadUpdateState, saveUpdateState, type UpdateState } from '../src/lib/update/state';

const DEFAULTS: UpdateState = { weekly: true, told: false, lastCheck: null, found: null };
const put = (db: ReturnType<typeof openTestDb>, value: string) =>
  db.execute("insert into settings (key, value) values ('updates', $1)", [value]);

describe('stored update state', () => {
  test('nothing stored: on, but nobody told yet', async () => {
    expect(await loadUpdateState(openTestDb())).toEqual(DEFAULTS);
  });
  test('round trip, twice', async () => {
    const db = openTestDb();
    await saveUpdateState(db, { weekly: true, told: true, lastCheck: 5, found: '0.2.1' });
    await saveUpdateState(db, { weekly: false, told: true, lastCheck: 6, found: null });
    expect(await loadUpdateState(db)).toEqual({ weekly: false, told: true, lastCheck: 6, found: null });
  });
  test.each(['not json', 'null', '[]', '{"weekly":"no","told":1,"lastCheck":"x","found":7}'])('a broken row gives the defaults: %s', async (v) => {
    const db = openTestDb();
    await put(db, v);
    expect(await loadUpdateState(db)).toEqual(DEFAULTS);
  });
  test('a found version that is not plain is dropped', async () => {
    const db = openTestDb();
    await put(db, '{"weekly":true,"told":true,"lastCheck":1,"found":"0.3.0-beta"}');
    expect((await loadUpdateState(db)).found).toBeNull();
  });
});

test.each([
  ['0.10.0', '0.9.9', true],
  ['1.0.0', '0.99.99', true],
  ['0.2.1', '0.2.0', true],
  ['0.2.0', '0.2.0', false],
  ['0.1.9', '0.2.0', false],
  ['1.0', '0.1.0', false],
  ['0.3.0-beta', '0.1.0', false],
])('isNewer(%s, %s) is %s', (a, b, want) => {
  expect(isNewer(a, b)).toBe(want);
});

describe('checkDue', () => {
  const DAY = 24 * 3_600_000;
  const now = 100 * DAY;
  const s = (o: Partial<UpdateState>): UpdateState => ({ weekly: true, told: true, lastCheck: null, found: null, ...o });
  test('not before the person was told', () => expect(checkDue(s({ told: false }), now)).toBe(false));
  test('not when turned off', () => expect(checkDue(s({ weekly: false }), now)).toBe(false));
  test('when never checked', () => expect(checkDue(s({}), now)).toBe(true));
  test('not after 6 days 23 h', () => expect(checkDue(s({ lastCheck: now - 7 * DAY + 3_600_000 }), now)).toBe(false));
  test('after 7 days', () => expect(checkDue(s({ lastCheck: now - 7 * DAY }), now)).toBe(true));
  test('when the last check is in the future (the clock was corrected)', () => expect(checkDue(s({ lastCheck: now + 90 * DAY }), now)).toBe(true));
});
