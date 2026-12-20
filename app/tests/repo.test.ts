import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import { makeTopic } from './helpers/topics';
import type { Db } from '../src/lib/db/db';
import { mulberry32 } from '../src/lib/study/cycle';
import { decodeTopic, encodeTopic } from '../src/lib/topics/encode';
import * as repo from '../src/lib/study/repo';
import { emptyTrigger } from '../src/lib/study/trigger';
import { localDate } from '../src/lib/study/dates';

const now = new Date(2026, 10, 22, 10);
const SHARED_ID = '11111111-2222-4333-8444-555555555555';

let db: Db;
let topicId: string;

async function items() {
  return db.select<{ exercise_id: string; position: number; state: string }>(
    'select exercise_id, position, state from cycle_items order by position',
  );
}
async function pos(n: number): Promise<repo.CycleItem> {
  const [r] = await db.select<{ cycle_id: number; exercise_id: string; variant_index: number; position: number; state: repo.ItemState; queued_at: string | null }>(
    'select * from cycle_items where position = $1',
    [n],
  );
  if (!r) throw new Error(`no item at ${n}`);
  return { cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at };
}

beforeEach(async () => {
  db = openTestDb();
  topicId = await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(1));
});

describe('studyTopic', () => {
  test('stores the topic, draws a first cycle and makes it active', async () => {
    const [row] = await db.select<{ status: string; json: string; source: string; file_hash: string }>('select * from topics');
    expect(row.status).toBe('in_progress');
    expect(row.file_hash).toBe('h1');
    expect(decodeTopic(row.json).meta.title).toBe('Test topic');
    expect(decodeTopic(row.json).meta.id).toBe(topicId);
    const cycles = await db.select<{ kind: string }>('select kind from cycles');
    expect(cycles).toEqual([{ kind: 'first' }]);
    const its = await items();
    expect(its.map((i) => i.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(its.every((i) => i.state === 'pending')).toBe(true);
    expect(await repo.getActiveTopicId(db)).toBe(topicId);
  });

  test('picking again with a changed file mid-cycle changes nothing', async () => {
    const again = await repo.studyTopic(db, { source: 'a.json', hash: 'h2', topic: makeTopic({ title: 'New' }) }, now, mulberry32(2));
    expect(again).toBe(topicId);
    expect(await db.select('select id from cycles')).toHaveLength(1);
    const [row] = await db.select<{ file_hash: string }>('select file_hash from topics');
    expect(row.file_hash).toBe('h1');
  });

  test('an open cycle with no items (crash mid-draw) is redrawn on the next pick', async () => {
    await db.execute('delete from cycle_items');
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(3));
    const open = await db.select<{ id: number }>('select id from cycles where finished_at is null');
    expect(open).toHaveLength(1);
    expect(await items()).toHaveLength(6);
  });

  test('two files with the same meta.id get different ids', async () => {
    const t = makeTopic({ id: SHARED_ID });
    const a = await repo.studyTopic(db, { source: 'x.json', hash: 'x', topic: t }, now, mulberry32(1));
    const b = await repo.studyTopic(db, { source: 'y.json', hash: 'y', topic: t }, now, mulberry32(1));
    expect(a).toBe(SHARED_ID);
    expect(b).not.toBe(SHARED_ID);
    expect(await repo.getTopic(db, b)).not.toBeNull();
  });

  test('a meta.id that is not a UUID is replaced', async () => {
    const id = await repo.studyTopic(db, { source: 'z.json', hash: 'z', topic: makeTopic({ id: 'my-topic' }) }, now, mulberry32(1));
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('listTopics and getTopic', async () => {
    const list = await repo.listTopics(db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: topicId, source: 'a.json', title: 'Test topic', status: 'in_progress', fileHash: 'h1' });
    expect((await repo.getTopic(db, topicId))?.exercises).toHaveLength(8);
    expect(await repo.getTopic(db, 'nope')).toBeNull();
  });
});

describe('item moves', () => {
  test('nextItem gives the lowest pending position', async () => {
    expect((await repo.nextItem(db, topicId))?.position).toBe(0);
  });

  test('a shown item is served again', async () => {
    await repo.markShown(db, await pos(0));
    const next = await repo.nextItem(db, topicId);
    expect(next?.position).toBe(0);
    expect(next?.state).toBe('shown');
  });

  test('queued items come first, oldest first', async () => {
    await repo.laterItem(db, await pos(3), new Date(2026, 10, 22, 10, 0));
    expect((await repo.nextItem(db, topicId))?.position).toBe(3);
    await repo.laterItem(db, await pos(1), new Date(2026, 10, 22, 10, 5));
    // Both queued now; the oldest comes first, before any pending item.
    const next = await repo.nextItem(db, topicId);
    expect(next?.position).toBe(3);
    expect(next?.state).toBe('queued');
  });

  test('skip moves the item to the end', async () => {
    await repo.skipItem(db, await pos(0));
    const its = await items();
    expect(its.at(-1)?.position).toBe(6);
    expect((await repo.nextItem(db, topicId))?.position).toBe(1);
  });

  test('submit saves the answer, marks answered and records the day', async () => {
    const it = await pos(0);
    await repo.submitAnswer(db, it, { value: true }, now);
    const [a] = await db.select<{ answer_json: string; exercise_id: string }>('select * from answers');
    expect(a.answer_json).toBe(JSON.stringify({ value: true }));
    expect(a.exercise_id).toBe(it.exerciseId);
    expect((await items())[0].state).toBe('answered');
    expect(await db.select('select date from activity_days')).toEqual([{ date: '2026-11-22' }]);
    await repo.submitAnswer(db, await pos(1), { value: false }, now);
    expect(await db.select('select date from activity_days')).toHaveLength(1);
  });

  test('releaseShown puts shown items back, same position', async () => {
    await repo.markShown(db, await pos(2));
    await repo.releaseShown(db);
    const its = await items();
    expect(its[2]).toMatchObject({ position: 2, state: 'pending' });
  });

  test('a queued item that was shown goes back to the queue', async () => {
    await repo.laterItem(db, await pos(4), now);
    await repo.markShown(db, (await repo.nextItem(db, topicId))!);
    await repo.releaseShown(db);
    expect((await items())[4].state).toBe('queued');
  });

  test('nextItem is null when everything is answered', async () => {
    for (let n = 0; n < 6; n++) await repo.submitAnswer(db, await pos(n), { value: true }, now);
    expect(await repo.nextItem(db, topicId)).toBeNull();
  });

  test('cycleCounts', async () => {
    await repo.submitAnswer(db, await pos(0), { value: true }, now);
    expect(await repo.cycleCounts(db, topicId)).toEqual({ total: 6, answered: 1 });
    expect(await repo.cycleCounts(db, 'nope')).toBeNull();
  });
});

describe('active topic and dates', () => {
  test('active id round trip and clear', async () => {
    await repo.setActiveTopicId(db, null);
    expect(await repo.getActiveTopicId(db)).toBeNull();
  });

  test('localDate pads', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('queue, trigger state, repair', () => {
  test('loadTrigger: empty or bad value gives emptyTrigger; save round trips', async () => {
    expect(await repo.loadTrigger(db, now)).toEqual(emptyTrigger(now));
    await db.execute("insert into settings (key, value) values ('trigger', '{bad')");
    expect(await repo.loadTrigger(db, now)).toEqual(emptyTrigger(now));
    const s = { studyMs: 1234, pushesToday: 2, pushDate: '2026-11-22', dndUntil: '2026-11-22T12:00:00.000Z' };
    await repo.saveTrigger(db, s);
    expect(await repo.loadTrigger(db, now)).toEqual(s);
  });

  test('loadTrigger: wrong field types fall back per field', async () => {
    await db.execute(`insert into settings (key, value) values ('trigger', '{"studyMs":"x","pushesToday":3,"pushDate":5,"dndUntil":7}')`);
    expect(await repo.loadTrigger(db, now)).toEqual({ ...emptyTrigger(now), pushesToday: 3 });
  });

  test('nextPending skips queued and answered items, lowest position first', async () => {
    await repo.laterItem(db, await pos(0), now);
    await repo.submitAnswer(db, await pos(1), { text: 'x' }, now);
    expect((await repo.nextPending(db, topicId))?.position).toBe(2);
  });

  test('oldestQueued orders by queued time', async () => {
    await repo.laterItem(db, await pos(3), new Date(2026, 10, 22, 11));
    await repo.laterItem(db, await pos(1), new Date(2026, 10, 22, 12));
    expect((await repo.oldestQueued(db, topicId))?.position).toBe(3);
  });

  test('queuedCount counts only that topic', async () => {
    await repo.laterItem(db, await pos(0), now);
    const other = await repo.studyTopic(db, { source: 'b.json', hash: 'h2', topic: makeTopic() }, now, mulberry32(2));
    const [o] = await db.select<{ cycle_id: number; exercise_id: string }>(
      'select ci.cycle_id, ci.exercise_id from cycle_items ci join cycles c on c.id = ci.cycle_id where c.topic_id = $1 limit 1', [other]);
    await db.execute("update cycle_items set state = 'queued', queued_at = $1 where cycle_id = $2 and exercise_id = $3", [now.toISOString(), o.cycle_id, o.exercise_id]);
    expect(await repo.queuedCount(db, topicId)).toBe(1);
    expect(await repo.queuedCount(db, other)).toBe(1);
  });

  test('releaseItem: back to queued if it was queued, else pending; others untouched', async () => {
    await repo.laterItem(db, await pos(0), now);
    const q = await pos(0);
    await repo.markShown(db, q);
    const p = await pos(1);
    await repo.markShown(db, p);
    await repo.releaseItem(db, q);
    expect((await pos(0)).state).toBe('queued');
    expect((await pos(1)).state).toBe('shown');
    await repo.releaseItem(db, p);
    expect((await pos(1)).state).toBe('pending');
  });

  test('repairEmptyCycle redraws an empty open cycle with the same kind', async () => {
    await db.execute("update cycles set kind = 'replay'");
    await db.execute('delete from cycle_items');
    expect(await repo.nextItem(db, topicId)).toBeNull();
    await repo.repairEmptyCycle(db, topicId, now, mulberry32(4));
    expect(await repo.nextItem(db, topicId)).not.toBeNull();
    expect(await db.select('select kind from cycles')).toEqual([{ kind: 'replay' }]);
  });

  test('repairEmptyCycle: answers left on an empty round (reset cut short) go with it', async () => {
    await repo.submitAnswer(db, await pos(0), { value: true }, now);
    await db.execute('delete from cycle_items');
    await repo.repairEmptyCycle(db, topicId, now, mulberry32(4));
    expect(await db.select('select * from answers')).toHaveLength(0);
    expect(await items()).toHaveLength(6);
  });

  test('repairEmptyCycle leaves a cycle with items alone', async () => {
    const before = await db.select('select id from cycles');
    await repo.repairEmptyCycle(db, topicId, now, mulberry32(4));
    expect(await db.select('select id from cycles')).toEqual(before);
    expect(await items()).toHaveLength(6);
  });
});

describe('resetTopic', () => {
  const n = async (table: string) => Number((await db.select<{ n: number }>(`select count(*) as n from ${table}`))[0].n);

  test('deletes the open round and its answers; status new', async () => {
    await repo.submitAnswer(db, await pos(0), { value: true }, now);
    await repo.resetTopic(db, topicId);
    expect(await repo.openCycleId(db, topicId)).toBeNull();
    expect(await n('answers')).toBe(0);
    expect(await n('cycle_items')).toBe(0);
    expect(await n('cycles')).toBe(0);
    expect(await repo.topicStatus(db, topicId)).toBe('new');
    expect(await repo.getActiveTopicId(db)).toBe(topicId);
  });

  test('only that topic is touched', async () => {
    const other = await repo.studyTopic(db, { source: 'b.json', hash: 'h2', topic: makeTopic() }, now, mulberry32(2));
    await repo.resetTopic(db, topicId);
    expect(await repo.openCycleId(db, other)).not.toBeNull();
    expect(await repo.topicStatus(db, other)).toBe('in_progress');
  });
});

describe('exams', () => {
  type Row = { cycle_id: number; exercise_id: string; variant_index: number; position: number; state: repo.ItemState; queued_at: string | null };
  const openCycle = async () => (await repo.openCycleId(db, topicId))!;

  /** Answers every item of the open cycle; ids in `wrong` get the wrong value. makeTopic: a_i key = i even, variant inverted. */
  async function answerAll(wrong: string[] = []) {
    const rows = await db.select<Row>('select * from cycle_items where cycle_id = $1', [await openCycle()]);
    for (const r of rows) {
      const i = Number(r.exercise_id.slice(1));
      const key = (i % 2 === 0) !== (r.variant_index === 1);
      const item: repo.CycleItem = { cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at };
      await repo.submitAnswer(db, item, { value: wrong.includes(r.exercise_id) ? !key : key }, now);
    }
  }
  /** Difficulties 1,2,3,1,2,3: missing a2 and a5 scores 0.5 (fail), missing a0 scores 11/12 (pass). */
  const FAIL = ['a2', 'a5'];

  async function examFor(wrong: string[]) {
    await answerAll(wrong);
    return repo.createExam(db, await openCycle(), now);
  }

  test('a fully answered cycle without an exam is found, then graded and saved at once', async () => {
    expect(await repo.answeredCycleWithoutExam(db, topicId)).toBeNull();
    await answerAll();
    const cycleId = await openCycle();
    expect(await repo.answeredCycleWithoutExam(db, topicId)).toBe(cycleId);
    const e = await repo.createExam(db, cycleId, now);
    expect(e).toMatchObject({ cycleId, topicId, kind: 'first', itemCount: 6, score: 1, passed: true, examMs: 0, revealedAt: null, seenAt: null });
    expect(await db.select('select * from exam_items where exam_id = $1', [e.id])).toHaveLength(6);
    const [row] = await db.select<{ topic_json: string; status: string }>('select topic_json, status from exams');
    expect(row.status).toBe('done');
    expect(decodeTopic(row.topic_json).meta.title).toBe('Test topic');
    expect(await repo.answeredCycleWithoutExam(db, topicId)).toBeNull();
  });

  test('a malformed answer scores 0 and never blocks the exam', async () => {
    await answerAll();
    await db.execute("update answers set answer_json = '{bad' where exercise_id = 'a0'");
    const e = await repo.createExam(db, await openCycle(), now);
    const [it] = await db.select<{ score: number }>("select score from exam_items where exercise_id = 'a0' and exam_id = $1", [e.id]);
    expect(it.score).toBe(0);
  });

  test('an exam saved without its items is dropped and found again', async () => {
    const e = await examFor([]);
    await db.execute('delete from exam_items');
    await repo.dropExamsWithoutItems(db);
    expect(await db.select('select id from exams')).toHaveLength(0);
    expect(await repo.answeredCycleWithoutExam(db, topicId)).toBe(e.cycleId);
  });

  test('runningExam and saveExamMs', async () => {
    const e = await examFor([]);
    await repo.saveExamMs(db, e.id, 2500);
    expect(await repo.runningExam(db)).toMatchObject({ id: e.id, examMs: 2500 });
  });

  test('reveal of a pass: cycle finished, topic completed, no open cycle', async () => {
    const e = await examFor(['a0']);
    expect(e.passed).toBe(true);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    const [c] = await db.select<{ finished_at: string | null }>('select finished_at from cycles where id = $1', [e.cycleId]);
    expect(c.finished_at).not.toBeNull();
    expect((await repo.listTopics(db))[0].status).toBe('completed');
    expect(await repo.openCycleId(db, topicId)).toBeNull();
    expect(await repo.runningExam(db)).toBeNull();
  });

  test('removeTopic deletes the topic and everything of it; points, milestones and other topics stay', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await db.execute("insert into wallet (delta, reason, exam_id, at) values (10, 'exam', $1, 'x')", [e.id]);
    await db.execute("insert into milestones (milestone_id, unlocked_at, exam_id) values ('first_pass', 'x', $1)", [e.id]);
    const other = await repo.studyTopic(db, { source: 'b.json', hash: 'h2', topic: makeTopic() }, now, mulberry32(2));
    await repo.setActiveTopicId(db, topicId);
    const count = async (sql: string, p: unknown[] = []) => Number((await db.select<{ n: number }>(sql, p))[0].n);
    const otherCycles = await count('select count(*) as n from cycles where topic_id = $1', [other]);

    await repo.removeTopic(db, topicId);

    expect(await count('select count(*) as n from topics where id = $1', [topicId])).toBe(0);
    expect(await count('select count(*) as n from cycles where topic_id = $1', [topicId])).toBe(0);
    expect(await count('select count(*) as n from exams where id = $1', [e.id])).toBe(0);
    expect(await count('select count(*) as n from exam_items where exam_id = $1', [e.id])).toBe(0);
    expect(await count('select count(*) as n from cycle_items where cycle_id not in (select id from cycles)')).toBe(0);
    expect(await count('select count(*) as n from answers where cycle_id not in (select id from cycles)')).toBe(0);
    expect(await count('select count(*) as n from cycles where topic_id = $1', [other])).toBe(otherCycles);
    expect(await count('select count(*) as n from cycle_items')).toBeGreaterThan(0);
    expect(await count('select count(*) as n from wallet')).toBe(1);
    expect(await count('select count(*) as n from milestones')).toBe(1);
    expect(await repo.getActiveTopicId(db)).toBeNull();
  });

  test('removeTopic of a topic that is not active keeps the active one', async () => {
    const other = await repo.studyTopic(db, { source: 'b.json', hash: 'h2', topic: makeTopic() }, now, mulberry32(2));
    await repo.setActiveTopicId(db, other);
    await repo.removeTopic(db, topicId);
    expect(await repo.getActiveTopicId(db)).toBe(other);
  });

  test('resetTopic keeps exams; a retake topic gets a normal round next', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await repo.resetTopic(db, topicId);
    expect(await repo.revealedExams(db, topicId)).toHaveLength(1);
    expect(await repo.topicStatus(db, topicId)).toBe('in_progress');
    expect(await repo.openCycleId(db, topicId)).toBeNull();
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(3));
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [await openCycle()]);
    expect(c.kind).toBe('first');
    expect(await repo.topicStatus(db, topicId)).toBe('in_progress');
  });

  test('resetTopic of a passed topic mid-replay: the next round is a replay again', async () => {
    const e = await examFor([]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(1));
    await repo.resetTopic(db, topicId);
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(2));
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [await openCycle()]);
    expect(c.kind).toBe('replay');
  });

  test('resetTopic: a crash before its last write still never rebuilds a retake', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    // Crash on the last delete: every earlier write is kept.
    const crashing: Db = {
      execute: (sql, params) => (/^delete from cycles where id/.test(sql) ? Promise.reject(new Error('crash')) : db.execute(sql, params)),
      select: (sql, params) => db.select(sql, params),
    };
    await expect(repo.resetTopic(crashing, topicId)).rejects.toThrow('crash');
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(3));
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [await openCycle()]);
    expect(c.kind).toBe('first');
  });

  test('resetTopic with no open round changes nothing', async () => {
    const e = await examFor(['a0']);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await repo.resetTopic(db, topicId);
    expect(await repo.topicStatus(db, topicId)).toBe('completed');
    expect(await db.select('select id from cycles')).toHaveLength(1);
  });

  test('reveal of a fail: status retake and a retake cycle of variants', async () => {
    const e = await examFor(FAIL);
    expect(e.passed).toBe(false);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    expect((await repo.listTopics(db))[0].status).toBe('retake');
    const open = await openCycle();
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [open]);
    expect(c.kind).toBe('retake');
    const its = await db.select<{ exercise_id: string; variant_index: number }>('select exercise_id, variant_index from cycle_items where cycle_id = $1', [open]);
    expect(its).toHaveLength(5);
    expect(its.map((i) => i.exercise_id)).toEqual(expect.arrayContaining(FAIL));
    expect(its.every((i) => i.variant_index !== 0)).toBe(true);
  });

  test('crash while saving the retake (empty cycle): the reveal rerun fills it', async () => {
    const e = await examFor(FAIL);
    await db.execute('update cycles set finished_at = $1 where id = $2', [now.toISOString(), e.cycleId]);
    await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, 'retake', $2)", [topicId, now.toISOString()]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    const open = await db.select<{ id: number }>('select id from cycles where finished_at is null');
    expect(open).toHaveLength(1);
    expect(await db.select('select * from cycle_items where cycle_id = $1', [open[0].id])).toHaveLength(5);
  });

  test('studying a retake topic with no open cycle rebuilds the retake, never a replay', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await db.execute('delete from cycle_items where cycle_id = $1', [await openCycle()]);
    await repo.studyTopic(db, { source: 'a.json', hash: 'h2', topic: makeTopic({ title: 'Changed' }) }, now, mulberry32(1));
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [await openCycle()]);
    expect(c.kind).toBe('retake');
    expect((await repo.listTopics(db))[0]).toMatchObject({ status: 'retake', title: 'Test topic' });
  });

  test('reveal twice leaves exactly one open retake cycle', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await db.execute('update exams set revealed_at = null');
    await repo.revealExam(db, e.id, now, mulberry32(2));
    expect(await db.select('select id from cycles where finished_at is null')).toHaveLength(1);
  });

  test('a retake comes from the failed exam snapshot, not a changed topics.json', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    // The file now has only a0–a2: a5 would be gone from topics.json.
    const small = makeTopic({ autoCount: 3, openCount: 0, title: 'New' });
    await db.execute('update topics set json = $1', [encodeTopic({ ...small, meta: { ...small.meta, id: topicId } })]);
    await db.execute('delete from cycle_items where cycle_id = $1', [await openCycle()]);
    await repo.repairEmptyCycle(db, topicId, now, mulberry32(1));
    const its = await db.select<{ exercise_id: string }>('select exercise_id from cycle_items where cycle_id = $1', [await openCycle()]);
    expect(its.map((i) => i.exercise_id)).toContain('a5');
    expect((await repo.examDetail(db, e.id))!.topic.meta.title).toBe('Test topic');
  });

  test('examDetail is null before the reveal, then has every item with its answer', async () => {
    const e = await examFor(FAIL);
    expect(await repo.examDetail(db, e.id)).toBeNull();
    await repo.revealExam(db, e.id, now, mulberry32(1));
    const d = (await repo.examDetail(db, e.id))!;
    expect(d.exam.id).toBe(e.id);
    expect(d.items.map((i) => i.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(d.items.find((i) => i.exerciseId === 'a2')!.score).toBe(0);
    expect(d.items[0].answer).toHaveProperty('value');
  });

  test('unseenResult until markSeen', async () => {
    const e = await examFor(FAIL);
    expect(await repo.unseenResult(db, topicId)).toBeNull();
    await repo.revealExam(db, e.id, now, mulberry32(1));
    expect((await repo.unseenResult(db, topicId))!.id).toBe(e.id);
    await repo.markSeen(db, e.id, now);
    expect(await repo.unseenResult(db, topicId)).toBeNull();
  });

  test('revealedExams newest first; a passed retake completes the topic', async () => {
    const first = await examFor(FAIL);
    await repo.revealExam(db, first.id, now, mulberry32(1));
    await answerAll();
    const second = await repo.createExam(db, await openCycle(), now);
    await repo.revealExam(db, second.id, now, mulberry32(1));
    const list = await repo.revealedExams(db, topicId);
    expect(list.map((x) => [x.id, x.kind])).toEqual([[second.id, 'retake'], [first.id, 'first']]);
    expect((await repo.listTopics(db))[0].status).toBe('completed');
  });

  test('usedVariants collects every cycle', async () => {
    const e = await examFor(FAIL);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    const used = await repo.usedVariants(db, topicId);
    expect([...used.get('a2')!].sort()).toEqual([0, 1]);
  });

  test('studying a completed topic draws a replay of unused variants', async () => {
    const e = await examFor([]);
    await repo.revealExam(db, e.id, now, mulberry32(1));
    await repo.studyTopic(db, { source: 'a.json', hash: 'h1', topic: makeTopic() }, now, mulberry32(1));
    const open = await openCycle();
    const [c] = await db.select<{ kind: string }>('select kind from cycles where id = $1', [open]);
    expect(c.kind).toBe('replay');
    const its = await db.select<{ variant_index: number }>('select variant_index from cycle_items where cycle_id = $1', [open]);
    expect(its.length).toBe(6);
    expect(its.every((i) => i.variant_index === 1)).toBe(true);
    expect((await repo.listTopics(db))[0].status).toBe('in_progress');
  });
});

describe('model grading storage', () => {
  const n = async (table: string) => Number((await db.select<{ n: number }>(`select count(*) as n from ${table}`))[0].n);
  let tid: string;
  let cycleId: number;

  /** A topic with a0 (difficulty 1, key true) and o0 (open, difficulty 2), drawn as one cycle a0, o0. */
  beforeEach(async () => {
    db = openTestDb();
    tid = await repo.studyTopic(db, { source: 'm.json', hash: 'h', topic: makeTopic({ autoCount: 1, openCount: 1 }) }, now, mulberry32(1));
    await db.execute('delete from cycle_items');
    await db.execute('delete from cycles');
    cycleId = await repo.saveCycle(db, tid, 'first', [{ exerciseId: 'a0', variantIndex: 0 }, { exerciseId: 'o0', variantIndex: 0 }], now);
  });
  async function answer(id: string, a: unknown) {
    const [r] = await db.select<{ position: number }>('select position from cycle_items where exercise_id = $1', [id]);
    await repo.submitAnswer(db, { cycleId, exerciseId: id, variantIndex: 0, position: r.position, state: 'pending', queuedAt: null }, a, now);
  }
  const grade = (score: number) => [{ exerciseId: 'o0', score, passed: score >= 0.6, pending: false, feedback: 'F', points: [score] }];

  test('an answered open item is pending: status grading, due now; auto items get passed', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: 'my answer' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: false });
    expect(e).toMatchObject({ status: 'grading', pendingCount: 1, attempts: 0, nextRetryAt: now.toISOString(), lastError: null });
    const rows = await db.select<{ exercise_id: string; pending: number; passed: number | null }>('select exercise_id, pending, passed from exam_items order by exercise_id');
    expect(rows.map((r) => [r.exercise_id, Number(r.pending), r.passed === null ? null : Number(r.passed)])).toEqual([['a0', 0, 1], ['o0', 1, 0]]);
  });

  test('only auto items: done at once', async () => {
    await db.execute('delete from cycle_items');
    await db.execute('delete from cycles');
    cycleId = await repo.saveCycle(db, tid, 'first', [{ exerciseId: 'a0', variantIndex: 0 }], now);
    await answer('a0', { value: true });
    expect(await repo.createExam(db, cycleId, now, { modelGrading: true })).toMatchObject({ status: 'done', pendingCount: 0 });
  });

  test('an empty open answer: done, 0, fixed feedback', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: '   ' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    expect(e.status).toBe('done');
    const [it] = await db.select<{ score: number; feedback: string }>("select score, feedback from exam_items where exercise_id = 'o0'");
    expect([Number(it.score), it.feedback]).toEqual([0, 'No answer was given.']);
  });

  test('pendingInputs, then saveModelGrades recomputes the score and is done once', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: 'my answer' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    const p = await repo.pendingInputs(db, e.id);
    expect(p?.items).toEqual([{ exerciseId: 'o0', variantIndex: 0, answer: { text: 'my answer' } }]);
    expect(p?.topic.meta.title).toBe('Test topic');
    const done = await repo.saveModelGrades(db, e.id, grade(0.5));
    // a0: 1 × difficulty 1, o0: 0.5 × difficulty 2 → 2 / 3.
    expect(done).toMatchObject({ status: 'done', pendingCount: 0, nextRetryAt: null });
    expect(done!.score).toBeCloseTo(2 / 3);
    const [it] = await db.select<{ feedback: string; points: string; passed: number }>("select feedback, points, passed from exam_items where exercise_id = 'o0'");
    expect([it.feedback, JSON.parse(it.points), Number(it.passed)]).toEqual(['F', [0.5], 0]);
    expect(await repo.pendingInputs(db, e.id)).toBeNull();
    await repo.saveModelGrades(db, e.id, grade(1));
    expect((await repo.examRow(db, e.id))!.score).toBeCloseTo(2 / 3);
  });

  test('saveModelGrades on a deleted exam: null, no throw', async () => {
    expect(await repo.saveModelGrades(db, 999, grade(1))).toBeNull();
  });

  test('runningExam skips a waiting exam; ungradedExams lists grading and waiting', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: 'x' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    expect((await repo.ungradedExams(db)).map((x) => x.id)).toEqual([e.id]);
    await repo.setWaiting(db, e.id);
    expect(await repo.runningExam(db)).toBeNull();
    expect((await repo.waitingExams(db)).map((x) => x.status)).toEqual(['waiting']);
    expect((await repo.ungradedExams(db)).map((x) => x.id)).toEqual([e.id]);
  });

  test('scheduleRetry and makeDue', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: 'x' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    await repo.scheduleRetry(db, e.id, { attempts: 3, nextRetryAt: null, lastError: 'bad_key' });
    expect(await repo.examRow(db, e.id)).toMatchObject({ attempts: 3, nextRetryAt: null, lastError: 'bad_key' });
    const later = new Date(now.getTime() + 60_000);
    await repo.makeDue(db, later, e.id);
    expect(await repo.examRow(db, e.id)).toMatchObject({ attempts: 3, nextRetryAt: later.toISOString() });
    await repo.makeDue(db, later, undefined, true);
    expect(await repo.examRow(db, e.id)).toMatchObject({ attempts: 0, nextRetryAt: later.toISOString() });
  });

  test('makeDue leaves graded exams alone', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: '' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    await repo.makeDue(db, now, undefined, true);
    expect((await repo.examRow(db, e.id))!.nextRetryAt).toBeNull();
  });

  test('resetTopic drops a waiting round with its exam; revealed exams stay', async () => {
    await answer('a0', { value: true });
    await answer('o0', { text: 'x' });
    const e = await repo.createExam(db, cycleId, now, { modelGrading: true });
    await repo.setWaiting(db, e.id);
    await repo.resetTopic(db, tid);
    expect(await n('exams')).toBe(0);
    expect(await n('exam_items')).toBe(0);
    expect(await n('answers')).toBe(0);
    expect(await n('cycles')).toBe(0);
  });
});

describe('retakes from model-graded exams', () => {
  let tid: string;
  /** a0–a4 (auto) and o0, o1 (open): a first cycle with all seven. Every auto answer is wrong, so
   *  at least 5 items are missed and the retake has no padding: it holds exactly the missed ones. */
  beforeEach(async () => {
    db = openTestDb();
    tid = await repo.studyTopic(db, { source: 'r.json', hash: 'h', topic: makeTopic({ autoCount: 5, openCount: 2 }) }, now, mulberry32(1), true);
  });
  async function answerAndExam() {
    const cycleId = (await repo.openCycleId(db, tid))!;
    const rows = await db.select<{ exercise_id: string; position: number }>('select exercise_id, position from cycle_items where cycle_id = $1', [cycleId]);
    expect(rows).toHaveLength(7);
    for (const r of rows) {
      const i = Number(r.exercise_id.slice(1));
      const a = r.exercise_id.startsWith('a') ? { value: i % 2 !== 0 } : { text: 'x' }; // auto key = i even: wrong
      await repo.submitAnswer(db, { cycleId, exerciseId: r.exercise_id, variantIndex: 0, position: r.position, state: 'pending', queuedAt: null }, a, now);
    }
    return repo.createExam(db, cycleId, now, { modelGrading: true });
  }
  async function retakeIds() {
    const open = (await repo.openCycleId(db, tid))!;
    return (await db.select<{ exercise_id: string }>('select exercise_id from cycle_items where cycle_id = $1', [open])).map((r) => r.exercise_id);
  }
  const g = (id: string, s: number) => ({ exerciseId: id, score: s, passed: s >= 0.6, pending: false, feedback: null, points: [s] });

  test('an open item at 0.7 (passMark 0.6) passed; one at 0.5 comes back', async () => {
    const e = await answerAndExam();
    await repo.saveModelGrades(db, e.id, [g('o0', 0.7), g('o1', 0.5)]);
    await repo.revealExam(db, e.id, now, mulberry32(2), true);
    const ids = await retakeIds();
    expect(ids).toContain('o1');
    expect(ids).not.toContain('o0');
    expect(ids).toHaveLength(6);
  });

  test('an old exam row with passed null counts score >= 1 as passed', async () => {
    const e = await answerAndExam();
    await repo.saveModelGrades(db, e.id, [g('o0', 1), g('o1', 0)]);
    await db.execute('update exam_items set passed = null');
    await repo.revealExam(db, e.id, now, mulberry32(2), true);
    const ids = await retakeIds();
    expect(ids).toContain('o1');
    expect(ids).not.toContain('o0');
  });
});

describe('passedTopicIds', () => {
  async function exam(topic: string, passed: boolean, revealed: boolean) {
    const cyc = await db.execute("insert into cycles (topic_id, kind, started_at) values ($1, 'first', 'x')", [topic]);
    await db.execute("insert into exams (cycle_id, status, score, passed, revealed_at) values ($1, 'done', 0.9, $2, $3)", [
      cyc.lastInsertId, passed ? 1 : 0, revealed ? 'now' : null,
    ]);
  }
  test('lists topics with a passed revealed exam only', async () => {
    const b = await repo.studyTopic(db, { source: 'b.json', hash: 'h', topic: makeTopic({ title: 'B' }) }, now, mulberry32(2));
    const c = await repo.studyTopic(db, { source: 'c.json', hash: 'h', topic: makeTopic({ title: 'C' }) }, now, mulberry32(3));
    await exam(topicId, true, true);
    await exam(b, true, false);
    await exam(c, false, true);
    expect(await repo.passedTopicIds(db)).toEqual(new Set([topicId]));
  });
});
