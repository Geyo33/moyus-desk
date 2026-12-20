import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import { makeTopic } from './helpers/topics';
import type { Db } from '../src/lib/db/db';
import { mulberry32 } from '../src/lib/study/cycle';
import * as repo from '../src/lib/study/repo';
import * as ledger from '../src/lib/rewards/ledger';
import { examPoints } from '../src/lib/rewards/points';

const now = new Date(2026, 11, 5, 10);
let db: Db;
let topicId: string;

type Row = { cycle_id: number; exercise_id: string; variant_index: number; position: number; state: repo.ItemState; queued_at: string | null };
const openCycle = async () => (await repo.openCycleId(db, topicId))!;
const study = (seed: number) => repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(seed));

/** Same answer helper as repo.test.ts: makeTopic's a_i key = i even, variant inverted. */
async function answerAll(wrong: string[] = [], at = now) {
  const rows = await db.select<Row>('select * from cycle_items where cycle_id = $1', [await openCycle()]);
  for (const r of rows) {
    const i = Number(r.exercise_id.slice(1));
    const key = (i % 2 === 0) !== (r.variant_index === 1);
    const item: repo.CycleItem = { cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at };
    await repo.submitAnswer(db, item, { value: wrong.includes(r.exercise_id) ? !key : key }, at);
  }
}
const FAIL = ['a2', 'a5'];
async function examFor(wrong: string[]) {
  await answerAll(wrong);
  return repo.createExam(db, await openCycle(), now);
}
/** Exam payments only (the first-pass bonus has its own tests). */
const wallet = () => db.select<{ delta: number; exam_id: number | null }>("select delta, exam_id from wallet where reason != 'first_pass_bonus' order by id");

beforeEach(async () => {
  db = openTestDb();
  topicId = await study(1);
});

describe('pay at reveal', () => {
  test('reveal pays and unlocks', async () => {
    const e = await examFor(['a0']);
    expect(await wallet()).toEqual([]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    const pts = examPoints(e.score, e.itemCount);
    expect(await wallet()).toEqual([{ delta: pts, exam_id: e.id }]);
    expect((await repo.examRow(db, e.id))!.points).toBe(pts);
    expect(await ledger.unlockedBy(db, e.id)).toEqual(['Grad cap']);
  });

  test('a failed reveal pays nothing', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    expect(await wallet()).toEqual([]);
    expect((await repo.examRow(db, e.id))!.points).toBe(0);
  });

  test('reveal run twice pays once', async () => {
    const e = await examFor([]);
    // A crash after the pay steps, before revealed_at: launch reveals again.
    await ledger.payExam(db, e, now);
    await ledger.grantMilestones(db, e.id, now);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await repo.revealExam(db, e.id, now, mulberry32(1));
    expect(await wallet()).toHaveLength(1);
    expect(await ledger.unlockedBy(db, e.id)).toEqual(['Grad cap', 'Star glasses']);
  });

  test('reset before reveal pays nothing', async () => {
    const e = await examFor([]);
    expect(e.revealedAt).toBeNull();
    await repo.resetTopic(db, topicId);
    expect(await wallet()).toEqual([]);
    expect(await db.select('select * from milestones')).toEqual([]);
  });

  test('a passed replay pays nothing', async () => {
    const e = await examFor([]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await study(1);
    const r = await examFor([]);
    expect(r.kind).toBe('replay');
    await repo.revealExam(db, r.id, now, mulberry32(1));
    expect(await wallet()).toHaveLength(1);
    expect((await repo.examRow(db, r.id))!.points).toBe(0);
  });

  test('retake after failed replay pays', async () => {
    await repo.revealExam(db, (await examFor([])).id, now, mulberry32(1));
    await study(1);
    const replay = await examFor(FAIL);
    expect(replay).toMatchObject({ kind: 'replay', passed: false });
    await repo.revealExam(db, replay.id, now, mulberry32(1));
    const retake = await examFor([]);
    expect(retake.kind).toBe('retake');
    await repo.revealExam(db, retake.id, now, mulberry32(1));
    const rows = await wallet();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({ delta: examPoints(retake.score, retake.itemCount), exam_id: retake.id });
  });
});

describe('which milestones each path checks', () => {
  test('an exam reveal does not credit the days milestone', async () => {
    const e = await examFor(['a0']);
    // Days from before points existed, never checked: the first launch reveals a leftover exam before back-pay.
    for (let d = 1; d <= 7; d++) await db.execute('insert into activity_days (date) values ($1)', [`2026-11-0${d}`]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    expect(await ledger.unlockedBy(db, e.id)).toEqual(['Grad cap']);
    await ledger.backPay(db, now);
    expect(await db.select("select exam_id from milestones where milestone_id = 'days_7'")).toEqual([{ exam_id: null }]);
  });

  test('an answer does not take an exam milestone', async () => {
    const e = await examFor(['a0']);
    await ledger.payExam(db, e, now); // paid, then a crash before the milestone step
    await study(1); // completed topic: a replay round to answer in
    const [r] = await db.select<Row>('select * from cycle_items where cycle_id = $1 limit 1', [await openCycle()]);
    await repo.submitAnswer(db, { cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at }, { value: true }, now);
    expect(await db.select('select * from milestones')).toEqual([]);
  });
});

describe('backPay', () => {
  test('backPay is idempotent and skips fails and replays', async () => {
    const pass = await examFor([]);
    // An exam revealed before points existed: revealed, no wallet row, points null.
    await db.execute("update exams set revealed_at = 'x' where id = $1", [pass.id]);
    const c2 = await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, 'first', 'x')", [topicId]);
    const fail = await db.execute("insert into exams (cycle_id, status, score, passed, revealed_at) values ($1, 'done', 0.3, 0, 'x')", [c2.lastInsertId]);
    const c3 = await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, 'replay', 'x')", [topicId]);
    const rep = await db.execute("insert into exams (cycle_id, status, score, passed, revealed_at) values ($1, 'done', 1, 1, 'x')", [c3.lastInsertId]);
    await ledger.backPay(db, now);
    await ledger.backPay(db, now);
    expect(await wallet()).toEqual([{ delta: examPoints(1, 6), exam_id: pass.id }]);
    expect((await repo.examRow(db, Number(fail.lastInsertId)))!.points).toBeNull();
    expect((await repo.examRow(db, Number(rep.lastInsertId)))!.points).toBeNull();
    expect(await db.select("select item_id from inventory where item_id = 'grad_cap'")).toHaveLength(1);
    expect(await db.select("select exam_id from milestones where milestone_id = 'first_pass'")).toEqual([{ exam_id: null }]);
  });

  test('backPay leaves unrevealed exams alone', async () => {
    await examFor([]);
    await ledger.backPay(db, now);
    expect(await wallet()).toEqual([]);
  });
});

test('answer on the 7th day unlocks days_7', async () => {
  for (let d = 1; d <= 6; d++) await db.execute('insert into activity_days (date) values ($1)', [`2026-11-0${d}`]);
  const [r] = await db.select<Row>('select * from cycle_items where cycle_id = $1 limit 1', [await openCycle()]);
  const item: repo.CycleItem = { cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at };
  await repo.submitAnswer(db, item, { value: true }, now);
  expect(await db.select("select exam_id from milestones where milestone_id = 'days_7'")).toEqual([{ exam_id: null }]);
});
