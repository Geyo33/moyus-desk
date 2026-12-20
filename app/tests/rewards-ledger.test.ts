import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import * as ledger from '../src/lib/rewards/ledger';
import { encodeTopic } from '../src/lib/topics/encode';
import { makeTopic } from './helpers/topics';
import { SAMPLES } from '../src/lib/topics/samples';

const now = new Date(2026, 11, 5, 10);
let db: Db;

type Kind = 'first' | 'retake' | 'replay';
/** A cycle + exam row; returns what payExam needs. */
async function exam(kind: Kind, passed: boolean, score: number, itemCount: number) {
  const c = await db.execute("insert into cycles (topic_id, kind, started_at) values ('t', $1, 'x')", [kind]);
  const e = await db.execute("insert into exams (cycle_id, status, score, passed) values ($1, 'done', $2, $3)", [c.lastInsertId, score, passed ? 1 : 0]);
  return { id: Number(e.lastInsertId), kind, passed, score, itemCount };
}
/** Wallet rows other than the first-pass bonus (tested on its own). */
const walletRows = () => db.select<{ delta: number; reason: string; exam_id: number | null }>("select delta, reason, exam_id from wallet where reason != 'first_pass_bonus' order by id");
const points = async (id: number) => (await db.select<{ points: number | null }>('select points from exams where id = $1', [id]))[0].points;

beforeEach(async () => {
  db = openTestDb();
  await db.execute("insert into topics (id, title, source, json, imported_at) values ('t', 'T', 's', '{}', 'x')");
});

describe('payExam', () => {
  test('pays a passed first exam', async () => {
    const e = await exam('first', true, 0.85, 20);
    await ledger.payExam(db, e, now);
    expect(await walletRows()).toEqual([{ delta: 85, reason: 'exam', exam_id: e.id }]);
    expect(await points(e.id)).toBe(85);
    expect(await ledger.balance(db)).toBe(85 + ledger.FIRST_PASS_BONUS);
  });

  test('pays nothing on fail or replay', async () => {
    const f = await exam('first', false, 0.4, 10);
    const r = await exam('replay', true, 1, 10);
    await ledger.payExam(db, f, now);
    await ledger.payExam(db, r, now);
    expect(await walletRows()).toEqual([]);
    expect(await points(f.id)).toBe(0);
    expect(await points(r.id)).toBe(0);
  });

  test('payExam twice writes one row', async () => {
    const e = await exam('retake', true, 0.8, 5);
    await ledger.payExam(db, e, now);
    await ledger.payExam(db, e, now);
    expect(await walletRows()).toHaveLength(1);
    expect(await ledger.balance(db)).toBe(20 + ledger.FIRST_PASS_BONUS);
  });
});

describe('first-pass bonus', () => {
  const bonusRows = () => db.select<{ delta: number; bonus_exam_id: number | null }>("select delta, bonus_exam_id from wallet where reason = 'first_pass_bonus'");

  test('the first paying exam gets +30 once', async () => {
    const a = await exam('first', true, 0.8, 10);
    await ledger.payExam(db, a, now);
    expect(await ledger.balance(db)).toBe((await points(a.id))! + ledger.FIRST_PASS_BONUS);
    expect(ledger.FIRST_PASS_BONUS).toBe(30);
    expect(await ledger.bonusFor(db, a.id)).toBe(30);
    const b = await exam('first', true, 0.9, 10);
    await ledger.payExam(db, b, now);
    expect(await bonusRows()).toEqual([{ delta: 30, bonus_exam_id: a.id }]);
    expect(await ledger.bonusFor(db, b.id)).toBeNull();
  });

  test('failed and replay exams never get the bonus', async () => {
    await ledger.payExam(db, await exam('first', false, 0.4, 10), now);
    await ledger.payExam(db, await exam('replay', true, 0.9, 10), now);
    expect(await bonusRows()).toEqual([]);
  });

  test('payExam twice pays the bonus once', async () => {
    const a = await exam('first', true, 0.8, 10);
    await ledger.payExam(db, a, now);
    await ledger.payExam(db, a, now);
    expect(await bonusRows()).toHaveLength(1);
  });

  test('crash between the exam row and the bonus: backPay pays it once', async () => {
    const a = await exam('first', true, 0.8, 10);
    await db.execute('update exams set revealed_at = $1 where id = $2', ['x', a.id]);
    await db.execute("insert into wallet (delta, reason, exam_id, at) values (40, 'exam', $1, 'x')", [a.id]);
    await ledger.backPay(db, now);
    await ledger.backPay(db, now);
    expect(await bonusRows()).toEqual([{ delta: 30, bonus_exam_id: a.id }]);
  });

  test('the passed count for milestones ignores the bonus row', async () => {
    await ledger.payExam(db, await exam('first', true, 0.8, 10), now);
    expect((await ledger.milestoneCounts(db)).passed).toBe(1);
  });

  test('the migration marks the bonus used on a profile that already passed', async () => {
    const old = openTestDb({ upTo: 5 });
    await old.execute("insert into wallet (delta, reason, exam_id, at) values (40, 'exam', 1, 'x')");
    old.migrate(6);
    const before = await ledger.balance(old);
    await old.execute("insert into topics (id, title, source, json, imported_at) values ('t', 'T', 's', '{}', 'x')");
    const c = await old.execute("insert into cycles (topic_id, kind, started_at) values ('t', 'first', 'x')");
    const e = await old.execute("insert into exams (cycle_id, status, score, passed) values ($1, 'done', 0.9, 1)", [c.lastInsertId]);
    await ledger.payExam(old, { id: Number(e.lastInsertId), kind: 'first', passed: true, score: 0.9, itemCount: 10 }, now);
    expect(before).toBe(40);
    expect(await ledger.bonusFor(old, Number(e.lastInsertId))).toBeNull();
    expect((await old.select<{ n: number }>("select count(*) as n from wallet where reason = 'first_pass_bonus' and delta > 0"))[0].n).toBe(0);
  });

  test('the migration leaves a fresh profile free to earn it', async () => {
    const fresh = openTestDb({ upTo: 5 });
    fresh.migrate(6);
    expect(await fresh.select("select * from wallet")).toEqual([]);
  });
});

describe('grantMilestones', () => {
  test('first pass grants grad cap once', async () => {
    const e = await exam('first', true, 0.8, 10);
    await ledger.payExam(db, e, now);
    expect(await ledger.grantMilestones(db, e.id, now)).toEqual(['first_pass']);
    expect(await db.select('select item_id, equipped from inventory')).toEqual([{ item_id: 'grad_cap', equipped: 0 }]);
    expect(await ledger.grantMilestones(db, e.id, now)).toEqual([]);
    expect(await ledger.unlockedBy(db, e.id)).toEqual(['Grad cap']);
  });

  test('nothing before any paid exam', async () => {
    await exam('first', false, 0.2, 10);
    expect(await ledger.grantMilestones(db, null, now)).toEqual([]);
  });

  test('perfect and counts', async () => {
    for (let i = 0; i < 5; i++) await ledger.payExam(db, await exam('first', true, i === 2 ? 1 : 0.8, 10), now);
    const got = await ledger.grantMilestones(db, 99, now);
    expect(got).toEqual(['first_pass', 'first_perfect', 'passed_5']);
    expect(await ledger.unlockedBy(db, 99)).toEqual(['Grad cap', 'Star glasses', 'School blazer']);
  });

  test('replays do not count toward perfect or passed', async () => {
    await ledger.payExam(db, await exam('replay', true, 1, 10), now);
    expect(await ledger.grantMilestones(db, null, now)).toEqual([]);
  });

  test('inventory row without milestone row still reports the unlock', async () => {
    const e = await exam('first', true, 0.8, 10);
    await ledger.payExam(db, e, now);
    await db.execute("insert into inventory (item_id, owned_at) values ('grad_cap', 'x')");
    expect(await ledger.grantMilestones(db, e.id, now)).toEqual(['first_pass']);
  });

  test('days_7 needs 7 distinct days', async () => {
    for (let d = 1; d <= 6; d++) await db.execute('insert into activity_days (date) values ($1)', [`2026-12-0${d}`]);
    expect(await ledger.grantMilestones(db, null, now)).toEqual([]);
    await db.execute("insert into activity_days (date) values ('2026-12-07')");
    expect(await ledger.grantMilestones(db, null, now)).toEqual(['days_7']);
    expect(await db.select("select exam_id from milestones where milestone_id = 'days_7'")).toEqual([{ exam_id: null }]);
    expect(await db.select("select item_id from inventory")).toEqual([{ item_id: 'ms_days_7' }]);
  });
});

test('addDevPoints returns new balance', async () => {
  expect(await ledger.addDevPoints(db, 100, now)).toBe(100);
  expect(await ledger.addDevPoints(db, 100, now)).toBe(200);
  expect((await walletRows()).map((r) => r.reason)).toEqual(['dev', 'dev']);
});

describe('series milestone', () => {
  /** A stored part of series `sid`; returns its topic id. */
  async function storePart(sid: string, part: number, of: number) {
    const id = `${sid}-p${part}`;
    const json = encodeTopic({ ...makeTopic({ title: id }), series: { id: sid, part, of } });
    await db.execute("insert into topics (id, title, source, json, imported_at) values ($1, $1, $2, $3, 'x')", [id, `${id}.json`, json]);
    return id;
  }
  /** A revealed exam of `kind` for the topic, paid as payExam would. */
  async function passFor(topicId: string, kind: Kind = 'first') {
    const c = await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, $2, 'x')", [topicId, kind]);
    const e = await db.execute("insert into exams (cycle_id, status, score, passed, revealed_at) values ($1, 'done', 0.8, 1, 'x')", [c.lastInsertId]);
    await ledger.payExam(db, { id: Number(e.lastInsertId), kind, passed: true, score: 0.8, itemCount: 10 }, now);
  }
  const series = (r: string[]) => r.filter((m) => m === 'series_done');

  test('needs every part paid', async () => {
    const p1 = await storePart('s', 1, 2);
    const p2 = await storePart('s', 2, 2);
    await passFor(p1);
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual([]);
    await passFor(p2);
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual(['series_done']);
    expect(await db.select("select item_id from inventory where item_id = 'book_stack'")).toEqual([{ item_id: 'book_stack' }]);
  });

  test('the built-in solar series unlocks Book stack once every part is paid', async () => {
    const parts = SAMPLES.filter((x) => x.name.startsWith('solar-system-'));
    const ids: string[] = [];
    for (const x of parts) {
      const id = `id-${x.name}`;
      await db.execute("insert into topics (id, title, source, json, imported_at) values ($1, $1, $2, $3, 'x')", [id, `builtin:${x.name}`, encodeTopic(JSON.parse(x.text))]);
      ids.push(id);
    }
    for (const id of ids.slice(0, -1)) await passFor(id);
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual([]);
    await passFor(ids.at(-1)!);
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual(['series_done']);
  });

  test('a replay pass does not count', async () => {
    const p1 = await storePart('s', 1, 2);
    const p2 = await storePart('s', 2, 2);
    await passFor(p1);
    await passFor(p2, 'replay');
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual([]);
  });

  test('parts of different series do not add up', async () => {
    await passFor(await storePart('a', 1, 2));
    await passFor(await storePart('b', 2, 2));
    expect(series(await ledger.grantMilestones(db, null, now))).toEqual([]);
  });

  test('milestoneCounts reports the best series, or 0 of 1 with none', async () => {
    expect((await ledger.milestoneCounts(db)).series).toEqual({ have: 0, need: 1 });
    await passFor(await storePart('a', 1, 3));
    await passFor(await storePart('a', 2, 3));
    await passFor(await storePart('b', 1, 2));
    expect((await ledger.milestoneCounts(db)).series).toEqual({ have: 2, need: 3 });
  });
});
