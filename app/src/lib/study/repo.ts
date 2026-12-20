// Every SQL statement for topics, cycles, items, answers and activity. The DB is the state;
// callers keep at most a cache. No UI or Tauri imports.
import type { Db } from '../db/db';
import { decodeTopic, encodeTopic } from '../topics/encode';
import type { Topic } from '../topics/schema';
import { drawCycle, type Rng } from './cycle';
import { localDate } from './dates';
import { examScore, isPass } from './grade';
import { gradeAll, type ExamInput, type ItemGrade } from './modelBatch';
import { ALL_KINDS, type ErrorKind } from '../providers/types';
import { buildRetake, drawReplay, type DrawnItem, type UsedVariants } from './retake';
import { emptyTrigger, type TriggerState } from './trigger';
import { grantMilestones, payExam } from '../rewards/ledger';

export type TopicStatus = 'new' | 'in_progress' | 'retake' | 'completed';
export type ItemState = 'pending' | 'shown' | 'queued' | 'answered';
export type CycleKind = 'first' | 'retake' | 'replay';
export type StoredTopic = { id: string; source: string; title: string; status: TopicStatus; fileHash: string | null; json: string };
export type CycleItem = { cycleId: number; exerciseId: string; variantIndex: number; position: number; state: ItemState; queuedAt: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_KEY = 'activeTopicId';
const TRIGGER_KEY = 'trigger';

type TopicRow = { id: string; source: string; title: string; status: TopicStatus; file_hash: string | null; json: string };
const toStored = (r: TopicRow): StoredTopic => ({
  id: r.id, source: r.source, title: r.title, status: r.status, fileHash: r.file_hash, json: r.json,
});

export async function listTopics(db: Db): Promise<StoredTopic[]> {
  const rows = await db.select<TopicRow>('select id, source, title, status, file_hash, json from topics order by imported_at');
  return rows.map(toStored);
}

export async function getTopic(db: Db, id: string): Promise<Topic | null> {
  const [r] = await db.select<{ json: string }>('select json from topics where id = $1', [id]);
  return r ? decodeTopic(r.json) : null;
}

export async function getActiveTopicId(db: Db): Promise<string | null> {
  const [r] = await db.select<{ value: string }>('select value from settings where key = $1', [ACTIVE_KEY]);
  try {
    const v = r ? JSON.parse(r.value) : null;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

export async function setActiveTopicId(db: Db, id: string | null): Promise<void> {
  await db.execute(
    'insert into settings (key, value) values ($1, $2) on conflict(key) do update set value = excluded.value',
    [ACTIVE_KEY, JSON.stringify(id)],
  );
}

export async function openCycleId(db: Db, topicId: string): Promise<number | null> {
  const [r] = await db.select<{ id: number }>(
    'select id from cycles where topic_id = $1 and finished_at is null order by id desc limit 1',
    [topicId],
  );
  return r?.id ?? null;
}

/** Inserts a cycle and its items (in order). Returns the cycle id. */
export async function saveCycle(db: Db, topicId: string, kind: CycleKind, items: DrawnItem[], now: Date): Promise<number> {
  const res = await db.execute('insert into cycles (topic_id, kind, started_at) values ($1, $2, $3)', [topicId, kind, now.toISOString()]);
  const cycleId = res.lastInsertId ?? (await openCycleId(db, topicId))!;
  if (!items.length) return cycleId;
  // One statement: all items are saved or none (a crash can't leave half a cycle).
  const values = items.map((_, i) => `($1, $${3 * i + 2}, $${3 * i + 3}, $${3 * i + 4})`).join(', ');
  await db.execute(
    `insert into cycle_items (cycle_id, exercise_id, variant_index, position) values ${values}`,
    [cycleId, ...items.flatMap((it, i) => [it.exerciseId, it.variantIndex, i])],
  );
  return cycleId;
}

/** Draws a first or replay cycle from `topic` and saves it. */
async function drawAndSave(db: Db, topicId: string, topic: Topic, kind: 'first' | 'replay', now: Date, rng: Rng, withOpen: boolean) {
  const items = kind === 'first' ? drawCycle(topic, rng, withOpen) : drawReplay(topic, await usedVariants(db, topicId), rng, withOpen);
  await saveCycle(db, topicId, kind, items, now);
}

/** Exercise id → every variant index that appeared in any cycle of the topic. */
export async function usedVariants(db: Db, topicId: string): Promise<UsedVariants> {
  const rows = await db.select<{ exercise_id: string; variant_index: number }>(
    'select ci.exercise_id, ci.variant_index from cycle_items ci join cycles c on c.id = ci.cycle_id where c.topic_id = $1',
    [topicId],
  );
  const used: UsedVariants = new Map();
  for (const r of rows) {
    if (!used.has(r.exercise_id)) used.set(r.exercise_id, new Set());
    used.get(r.exercise_id)!.add(Number(r.variant_index));
  }
  return used;
}

/**
 * An open cycle left with no items by a crash between its two writes (or a reset cut short): delete
 * it, and any answers still pointing at it, so it's redrawn.
 */
async function dropEmptyOpenCycle(db: Db, topicId: string) {
  await db.execute(
    `delete from answers where cycle_id in (
       select id from cycles where topic_id = $1 and finished_at is null
         and not exists (select 1 from cycle_items where cycle_id = cycles.id))`,
    [topicId],
  );
  await db.execute(
    `delete from cycles where topic_id = $1 and finished_at is null
       and not exists (select 1 from cycle_items where cycle_id = cycles.id)`,
    [topicId],
  );
}

/**
 * Makes a topic active. New source → stored (snapshot) with a first cycle. Known source with no
 * open cycle → snapshot refreshed and a new cycle drawn. Known source mid-cycle → nothing changes.
 */
export async function studyTopic(db: Db, c: { source: string; hash: string; topic: Topic }, now: Date, rng: Rng, withOpen = false): Promise<string> {
  const [existing] = await db.select<{ id: string }>('select id from topics where source = $1', [c.source]);
  let id: string;
  if (existing) {
    id = existing.id;
    await dropEmptyOpenCycle(db, id);
    const failed = (await topicStatus(db, id)) === 'retake' ? await latestFailedExam(db, id) : null;
    if ((await openCycleId(db, id)) === null && failed) {
      // A retake is never a replay and never refreshes the snapshot: rebuild it from its exam.
      await saveRetake(db, failed, now, rng, withOpen);
    } else if ((await openCycleId(db, id)) === null) {
      const topic = { ...c.topic, meta: { ...c.topic.meta, id } };
      await db.execute('update topics set json = $1, file_hash = $2, title = $3, status = $4 where id = $5', [
        encodeTopic(topic), c.hash, topic.meta.title, 'in_progress', id,
      ]);
      // A replay only once the topic was passed; before that (new, or reset) it's a normal first round.
      const [{ n }] = await db.select<{ n: number }>(
        'select count(*) as n from exams e join cycles c on c.id = e.cycle_id where c.topic_id = $1 and e.passed = 1 and e.revealed_at is not null',
        [id],
      );
      await drawAndSave(db, id, topic, Number(n) > 0 ? 'replay' : 'first', now, rng, withOpen);
    }
  } else {
    const wanted = c.topic.meta.id;
    const taken = wanted && UUID.test(wanted) ? (await db.select('select 1 from topics where id = $1', [wanted])).length > 0 : true;
    id = !taken && wanted ? wanted : crypto.randomUUID();
    const topic = { ...c.topic, meta: { ...c.topic.meta, id } };
    await db.execute(
      `insert into topics (id, title, source, file_hash, series_id, series_part, status, json, imported_at)
       values ($1, $2, $3, $4, $5, $6, 'in_progress', $7, $8)`,
      [id, topic.meta.title, c.source, c.hash, topic.series?.id ?? null, topic.series?.part ?? null, encodeTopic(topic), now.toISOString()],
    );
    await drawAndSave(db, id, topic, 'first', now, rng, withOpen);
  }
  await setActiveTopicId(db, id);
  return id;
}

/**
 * A clean start: deletes the topic's open round. Exams and finished rounds stay. Status: 'new' with
 * no other rounds, else 'in_progress' (a retake topic gets a normal round next, never a retake).
 * No transaction, so each crash point is safe: a waiting exam of the round goes first (see below),
 * then the status (a crash then leaves the round as it was), then the items (a crash then leaves an
 * empty open cycle, which the repair paths drop with its answers), then the answers and the cycle.
 */
export async function resetTopic(db: Db, topicId: string): Promise<void> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return;
  // A waiting (or still grading) exam of this round goes first: a crash after this leaves an
  // answered round without an exam, which the launch repair grades again.
  await db.execute(
    'delete from exam_items where exam_id in (select id from exams where cycle_id = $1 and revealed_at is null)',
    [cycleId],
  );
  await db.execute('delete from exams where cycle_id = $1 and revealed_at is null', [cycleId]);
  const [{ n }] = await db.select<{ n: number }>('select count(*) as n from cycles where topic_id = $1 and id != $2', [topicId, cycleId]);
  await db.execute('update topics set status = $1 where id = $2', [Number(n) === 0 ? 'new' : 'in_progress', topicId]);
  await db.execute('delete from cycle_items where cycle_id = $1', [cycleId]);
  await db.execute('delete from answers where cycle_id = $1', [cycleId]);
  await db.execute('delete from cycles where id = $1', [cycleId]);
}

/**
 * Deletes a topic and all of it: rounds, items, answers, exams. Points (wallet) and unlocked
 * milestones stay. Exam ids are AUTOINCREMENT, so a removed id is never reused. The topic row goes
 * last, so a crash part way leaves it listed and Remove can run again.
 */
export async function removeTopic(db: Db, topicId: string): Promise<void> {
  const cycles = 'select id from cycles where topic_id = $1';
  await db.execute(`delete from exam_items where exam_id in (select id from exams where cycle_id in (${cycles}))`, [topicId]);
  await db.execute(`delete from exams where cycle_id in (${cycles})`, [topicId]);
  await db.execute(`delete from answers where cycle_id in (${cycles})`, [topicId]);
  await db.execute(`delete from cycle_items where cycle_id in (${cycles})`, [topicId]);
  await db.execute('delete from cycles where topic_id = $1', [topicId]);
  if ((await getActiveTopicId(db)) === topicId) await setActiveTopicId(db, null);
  await db.execute('delete from topics where id = $1', [topicId]);
}

type ItemRow = { cycle_id: number; exercise_id: string; variant_index: number; position: number; state: ItemState; queued_at: string | null };
const toItem = (r: ItemRow): CycleItem => ({
  cycleId: r.cycle_id, exerciseId: r.exercise_id, variantIndex: r.variant_index, position: r.position, state: r.state, queuedAt: r.queued_at,
});

/** The item to show: one already shown, else the oldest queued, else the lowest pending position. */
export async function nextItem(db: Db, topicId: string): Promise<CycleItem | null> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return null;
  const [r] = await db.select<ItemRow>(
    `select * from cycle_items where cycle_id = $1 and state != 'answered'
     order by case state when 'shown' then 0 when 'queued' then 1 else 2 end, queued_at, position
     limit 1`,
    [cycleId],
  );
  return r ? toItem(r) : null;
}

async function setState(db: Db, item: CycleItem, state: ItemState, queuedAt: string | null = null) {
  await db.execute('update cycle_items set state = $1, queued_at = $2 where cycle_id = $3 and exercise_id = $4', [
    state, queuedAt, item.cycleId, item.exerciseId,
  ]);
}

export async function markShown(db: Db, item: CycleItem): Promise<void> {
  await setState(db, item, 'shown', item.queuedAt);
}

/** Answer first, then the item, then the day: a crash in between re-asks, never loses. */
export async function submitAnswer(db: Db, item: CycleItem, answer: unknown, now: Date): Promise<void> {
  await db.execute(
    'insert or replace into answers (cycle_id, exercise_id, variant_index, answer_json, answered_at) values ($1, $2, $3, $4, $5)',
    [item.cycleId, item.exerciseId, item.variantIndex, JSON.stringify(answer), now.toISOString()],
  );
  await setState(db, item, 'answered');
  await db.execute('insert or ignore into activity_days (date) values ($1)', [localDate(now)]);
  await grantMilestones(db, null, now, 'days');
}

export async function laterItem(db: Db, item: CycleItem, now: Date): Promise<void> {
  await setState(db, item, 'queued', now.toISOString());
}

export async function skipItem(db: Db, item: CycleItem): Promise<void> {
  await db.execute(
    `update cycle_items set state = 'pending', queued_at = null,
       position = (select max(position) + 1 from cycle_items where cycle_id = $1)
     where cycle_id = $1 and exercise_id = $2`,
    [item.cycleId, item.exerciseId],
  );
}

/** Every shown item back to pending (restart, panel closed, panel switched to another view). */
export async function releaseShown(db: Db): Promise<void> {
  await db.execute("update cycle_items set state = case when queued_at is null then 'pending' else 'queued' end where state = 'shown'");
}

/** Puts one shown item back: to the queue if it came from there, else pending (same position). */
export async function releaseItem(db: Db, item: CycleItem): Promise<void> {
  await db.execute(
    `update cycle_items set state = case when queued_at is null then 'pending' else 'queued' end
     where cycle_id = $1 and exercise_id = $2 and state = 'shown'`,
    [item.cycleId, item.exerciseId],
  );
}

async function firstItem(db: Db, topicId: string, where: string, order: string): Promise<CycleItem | null> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return null;
  const [r] = await db.select<ItemRow>(`select * from cycle_items where cycle_id = $1 and ${where} order by ${order} limit 1`, [cycleId]);
  return r ? toItem(r) : null;
}

/** What a push offers: the pending item with the lowest position (never a queued one). */
export function nextPending(db: Db, topicId: string): Promise<CycleItem | null> {
  return firstItem(db, topicId, "state = 'pending'", 'position');
}

export function oldestQueued(db: Db, topicId: string): Promise<CycleItem | null> {
  return firstItem(db, topicId, "state = 'queued'", 'queued_at, position');
}

/** Queued items in that topic's open cycle. */
export async function queuedCount(db: Db, topicId: string): Promise<number> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return 0;
  const [r] = await db.select<{ n: number }>("select count(*) as n from cycle_items where cycle_id = $1 and state = 'queued'", [cycleId]);
  return Number(r.n);
}

/** An open cycle left empty by a crash between its two inserts is drawn again, same kind. */
export async function repairEmptyCycle(db: Db, topicId: string, now: Date, rng: Rng, withOpen = false): Promise<void> {
  const [c] = await db.select<{ kind: CycleKind }>(
    `select kind from cycles where topic_id = $1 and finished_at is null
       and not exists (select 1 from cycle_items where cycle_id = cycles.id)
     order by id desc limit 1`,
    [topicId],
  );
  if (!c) return;
  const topic = await getTopic(db, topicId);
  if (!topic) return;
  await dropEmptyOpenCycle(db, topicId);
  if ((await openCycleId(db, topicId)) !== null) return;
  if (c.kind === 'retake') {
    // Rebuilt from the exam it follows, so it matches that exam's snapshot.
    const e = await latestFailedExam(db, topicId);
    if (e) {
      await saveRetake(db, e, now, rng, withOpen);
      return;
    }
  }
  await drawAndSave(db, topicId, topic, c.kind === 'replay' ? 'replay' : 'first', now, rng, withOpen);
}

export async function loadTrigger(db: Db, now: Date): Promise<TriggerState> {
  const base = emptyTrigger(now);
  const [r] = await db.select<{ value: string }>('select value from settings where key = $1', [TRIGGER_KEY]);
  let v: Record<string, unknown> = {};
  try {
    const parsed = r ? JSON.parse(r.value) : null;
    if (parsed && typeof parsed === 'object') v = parsed;
  } catch {
    // bad value: defaults
  }
  const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d);
  return {
    studyMs: num(v.studyMs, base.studyMs),
    pushesToday: num(v.pushesToday, base.pushesToday),
    pushDate: typeof v.pushDate === 'string' ? v.pushDate : base.pushDate,
    dndUntil: typeof v.dndUntil === 'string' ? v.dndUntil : null,
  };
}

export async function saveTrigger(db: Db, s: TriggerState): Promise<void> {
  await db.execute(
    'insert into settings (key, value) values ($1, $2) on conflict(key) do update set value = excluded.value',
    [TRIGGER_KEY, JSON.stringify(s)],
  );
}

export async function cycleCounts(db: Db, topicId: string): Promise<{ total: number; answered: number } | null> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return null;
  const [r] = await db.select<{ total: number; answered: number }>(
    "select count(*) as total, coalesce(sum(state = 'answered'), 0) as answered from cycle_items where cycle_id = $1",
    [cycleId],
  );
  return { total: Number(r.total), answered: Number(r.answered) };
}

// ---- Exams ----

export type ExamRow = {
  id: number;
  cycleId: number;
  topicId: string;
  kind: CycleKind;
  itemCount: number;
  score: number;
  passed: boolean;
  examMs: number;
  gradedAt: string;
  revealedAt: string | null;
  seenAt: string | null;
  /** grading: phase running, model items pending. waiting: phase over, still pending. done: graded. */
  status: ExamStatus;
  /** Failed grading attempts since launch or the last provider change. */
  attempts: number;
  /** When the next grading attempt is due; null = none planned (graded, or stopped until the user acts). */
  nextRetryAt: string | null;
  lastError: ErrorKind | null;
  /** Items the model hasn't graded yet. */
  pendingCount: number;
  /** Points paid at reveal (0 for fails and replays); null before reveal and on old unpaid exams. */
  points: number | null;
};
export type ExamStatus = 'grading' | 'waiting' | 'done';
export type ExamDetail = {
  exam: ExamRow;
  topic: Topic;
  /** `passed` null on rows from before 0003 (read as score >= 1). */
  items: { exerciseId: string; variantIndex: number; position: number; score: number; answer: unknown; passed: boolean | null; feedback: string | null }[];
};

type ExamDbRow = {
  id: number; cycle_id: number; topic_id: string; kind: CycleKind; item_count: number; score: number; passed: number;
  exam_ms: number; graded_at: string; revealed_at: string | null; seen_at: string | null;
  status: ExamStatus; attempts: number; next_retry_at: string | null; last_error: string | null; pending_count: number;
  points: number | null;
};
const EXAM_SELECT = `select e.id, e.cycle_id, c.topic_id, c.kind, e.score, e.passed, e.exam_ms, e.graded_at, e.revealed_at, e.seen_at,
  e.status, e.attempts, e.next_retry_at, e.last_error, e.points,
  (select count(*) from exam_items where exam_id = e.id) as item_count,
  (select count(*) from exam_items where exam_id = e.id and pending = 1) as pending_count
  from exams e join cycles c on c.id = e.cycle_id`;
const toExam = (r: ExamDbRow): ExamRow => ({
  id: Number(r.id), cycleId: Number(r.cycle_id), topicId: r.topic_id, kind: r.kind, itemCount: Number(r.item_count),
  score: Number(r.score), passed: !!Number(r.passed), examMs: Number(r.exam_ms), gradedAt: r.graded_at,
  revealedAt: r.revealed_at, seenAt: r.seen_at, status: r.status, attempts: Number(r.attempts), nextRetryAt: r.next_retry_at,
  lastError: (ALL_KINDS as readonly string[]).includes(r.last_error ?? '') ? (r.last_error as ErrorKind) : null,
  pendingCount: Number(r.pending_count),
  points: r.points === null ? null : Number(r.points),
});

export async function examRow(db: Db, examId: number): Promise<ExamRow | null> {
  const [r] = await db.select<ExamDbRow>(`${EXAM_SELECT} where e.id = $1`, [examId]);
  return r ? toExam(r) : null;
}

const parseAnswer = (json: string | null): unknown => {
  try {
    return json === null ? null : JSON.parse(json);
  } catch {
    return null; // scores 0
  }
};

export async function cycleTopicId(db: Db, cycleId: number): Promise<string | null> {
  const [r] = await db.select<{ topic_id: string }>('select topic_id from cycles where id = $1', [cycleId]);
  return r?.topic_id ?? null;
}

/** A cycle with `finished_at` set: its exam's reveal started (step a). */
export async function isCycleFinished(db: Db, cycleId: number): Promise<boolean> {
  const [r] = await db.select<{ finished_at: string | null }>('select finished_at from cycles where id = $1', [cycleId]);
  return !!r?.finished_at;
}

export async function topicStatus(db: Db, topicId: string): Promise<TopicStatus | null> {
  const [r] = await db.select<{ status: TopicStatus }>('select status from topics where id = $1', [topicId]);
  return r?.status ?? null;
}

/** The topic's open cycle when every item is answered and it has no exam yet. */
export async function answeredCycleWithoutExam(db: Db, topicId: string): Promise<number | null> {
  const cycleId = await openCycleId(db, topicId);
  if (cycleId === null) return null;
  const [r] = await db.select<{ total: number; open: number; exams: number }>(
    `select count(*) as total, coalesce(sum(state != 'answered'), 0) as open,
       (select count(*) from exams where cycle_id = $1) as exams
     from cycle_items where cycle_id = $1`,
    [cycleId],
  );
  return Number(r.total) > 0 && Number(r.open) === 0 && Number(r.exams) === 0 ? cycleId : null;
}

/** The cycle's items with their answers, in cycle order. */
async function cycleInputs(db: Db, cycleId: number): Promise<ExamInput[]> {
  const rows = await db.select<{ exercise_id: string; variant_index: number; answer_json: string | null }>(
    `select ci.exercise_id, ci.variant_index, a.answer_json from cycle_items ci
     left join answers a on a.cycle_id = ci.cycle_id and a.exercise_id = ci.exercise_id
     where ci.cycle_id = $1 order by ci.position`,
    [cycleId],
  );
  return rows.map((r) => ({ exerciseId: r.exercise_id, variantIndex: Number(r.variant_index), answer: parseAnswer(r.answer_json) }));
}

/** Exam score over every item (difficulty from the topic). Pending items count 0 until graded. */
function scoreOf(topic: Topic, items: { exerciseId: string; score: number }[]): { score: number; passed: boolean } {
  const score = examScore(items.map((it) => ({ score: it.score, difficulty: topic.exercises.find((e) => e.id === it.exerciseId)?.difficulty ?? 1 })));
  return { score, passed: isPass(score, topic.session.passScore) };
}

/**
 * Grades the cycle against the topic snapshot and saves the exam, then its items. Auto items are
 * graded at once; items for the model stay pending (status 'grading', due now). With nothing
 * pending the exam is 'done' at once. `modelGrading`: a provider is connected, so
 * `llmFallback` misses go to the model too (open answers always do).
 */
export async function createExam(db: Db, cycleId: number, now: Date, opts: { modelGrading: boolean } = { modelGrading: false }): Promise<ExamRow> {
  const [c] = await db.select<{ topic_id: string }>('select topic_id from cycles where id = $1', [cycleId]);
  const [t] = await db.select<{ json: string }>('select json from topics where id = $1', [c.topic_id]);
  const topic = decodeTopic(t.json);
  const items = gradeAll(topic, await cycleInputs(db, cycleId), opts.modelGrading);
  const { score, passed } = scoreOf(topic, items);
  const pending = items.some((it) => it.pending);
  const res = await db.execute(
    'insert into exams (cycle_id, status, score, passed, graded_at, topic_json, next_retry_at) values ($1, $2, $3, $4, $5, $6, $7)',
    [cycleId, pending ? 'grading' : 'done', score, passed ? 1 : 0, now.toISOString(), t.json, pending ? now.toISOString() : null],
  );
  const examId = res.lastInsertId!;
  const values = items.map((_, i) => `($1, ${[2, 3, 4, 5, 6].map((k) => `$${5 * i + k}`).join(', ')})`).join(', ');
  await db.execute(`insert into exam_items (exam_id, exercise_id, score, feedback, pending, passed) values ${values}`, [
    examId, ...items.flatMap((it) => [it.exerciseId, it.score, it.feedback, it.pending ? 1 : 0, it.passed ? 1 : 0]),
  ]);
  return (await examRow(db, examId))!;
}

/** The exam's topic snapshot (falls back to the stored topic for exams saved before snapshots were kept). */
async function examTopic(db: Db, examId: number): Promise<Topic | null> {
  const [r] = await db.select<{ topic_json: string; topic_id: string }>(
    'select e.topic_json, c.topic_id from exams e join cycles c on c.id = e.cycle_id where e.id = $1',
    [examId],
  );
  if (!r) return null;
  return r.topic_json ? decodeTopic(r.topic_json) : getTopic(db, r.topic_id);
}

/** The items the model still has to grade, with the exam's topic. Null when the exam is gone or nothing is pending. */
export async function pendingInputs(db: Db, examId: number): Promise<{ topic: Topic; items: ExamInput[] } | null> {
  const e = await examRow(db, examId);
  if (!e || e.pendingCount === 0) return null;
  const topic = await examTopic(db, examId);
  if (!topic) return null;
  const pending = new Set(
    (await db.select<{ exercise_id: string }>('select exercise_id from exam_items where exam_id = $1 and pending = 1', [examId])).map((r) => r.exercise_id),
  );
  return { topic, items: (await cycleInputs(db, e.cycleId)).filter((it) => pending.has(it.exerciseId)) };
}

/**
 * Saves the model's grades on items still pending, recomputes the exam score over all items and
 * marks the exam 'done' (retry fields cleared). Null when the exam is gone.
 */
export async function saveModelGrades(db: Db, examId: number, grades: ItemGrade[]): Promise<ExamRow | null> {
  const topic = await examTopic(db, examId);
  if (!topic) return null;
  for (const g of grades) {
    await db.execute(
      'update exam_items set score = $1, feedback = $2, points = $3, passed = $4, pending = 0 where exam_id = $5 and exercise_id = $6 and pending = 1',
      [g.score, g.feedback, g.points ? JSON.stringify(g.points) : null, g.passed ? 1 : 0, examId, g.exerciseId],
    );
  }
  const all = await db.select<{ exercise_id: string; score: number; pending: number }>(
    'select exercise_id, score, pending from exam_items where exam_id = $1',
    [examId],
  );
  if (all.some((r) => Number(r.pending) === 1)) return examRow(db, examId);
  const { score, passed } = scoreOf(topic, all.map((r) => ({ exerciseId: r.exercise_id, score: Number(r.score) })));
  await db.execute(
    "update exams set status = 'done', score = $1, passed = $2, next_retry_at = null, last_error = null where id = $3 and status != 'done'",
    [score, passed ? 1 : 0, examId],
  );
  return examRow(db, examId);
}

/** The phase ended before the grades came: the exam waits. */
export async function setWaiting(db: Db, examId: number): Promise<void> {
  await db.execute("update exams set status = 'waiting' where id = $1 and status = 'grading'", [examId]);
}

/** Exams with items still to grade (grading or waiting), oldest first. */
export async function ungradedExams(db: Db): Promise<ExamRow[]> {
  return (await db.select<ExamDbRow>(`${EXAM_SELECT} where e.status in ('grading', 'waiting') order by e.id`)).map(toExam);
}

/** Exams not revealed yet, oldest first. */
export async function unrevealedExams(db: Db): Promise<ExamRow[]> {
  return (await db.select<ExamDbRow>(`${EXAM_SELECT} where e.revealed_at is null order by e.id`)).map(toExam);
}

/** Exams whose phase is over and whose grades haven't come yet, oldest first. */
export async function waitingExams(db: Db): Promise<ExamRow[]> {
  return (await db.select<ExamDbRow>(`${EXAM_SELECT} where e.status = 'waiting' order by e.id`)).map(toExam);
}

export async function scheduleRetry(db: Db, examId: number, r: { attempts: number; nextRetryAt: Date | null; lastError: ErrorKind }): Promise<void> {
  await db.execute(
    "update exams set attempts = $1, next_retry_at = $2, last_error = $3 where id = $4 and status != 'done'",
    [r.attempts, r.nextRetryAt?.toISOString() ?? null, r.lastError, examId],
  );
}

/** Makes one ungraded exam (or all) due at `now`; `resetAttempts` restarts the backoff schedule. */
export async function makeDue(db: Db, now: Date, examId?: number, resetAttempts = false): Promise<void> {
  const reset = resetAttempts ? ', attempts = 0' : '';
  if (examId === undefined) {
    await db.execute(`update exams set next_retry_at = $1${reset} where status in ('grading', 'waiting')`, [now.toISOString()]);
  } else {
    await db.execute(`update exams set next_retry_at = $1${reset} where id = $2 and status in ('grading', 'waiting')`, [now.toISOString(), examId]);
  }
}

/** An exam row saved without its items (crash between the two inserts): gone, so it's graded again. */
export async function dropExamsWithoutItems(db: Db): Promise<void> {
  await db.execute('delete from exams where not exists (select 1 from exam_items where exam_id = exams.id)');
}

/** The exam whose phase hasn't ended (not revealed, not waiting). At most one: switching topic is blocked meanwhile. */
export async function runningExam(db: Db): Promise<ExamRow | null> {
  const [r] = await db.select<ExamDbRow>(`${EXAM_SELECT} where e.revealed_at is null and e.status != 'waiting' order by e.id desc limit 1`);
  return r ? toExam(r) : null;
}

export async function saveExamMs(db: Db, examId: number, ms: number): Promise<void> {
  await db.execute('update exams set exam_ms = $1 where id = $2', [Math.round(ms), examId]);
}

/** The topic's newest revealed failed exam (what a retake follows). */
async function latestFailedExam(db: Db, topicId: string): Promise<ExamRow | null> {
  const [r] = await db.select<ExamDbRow>(
    `${EXAM_SELECT} where c.topic_id = $1 and e.revealed_at is not null and e.passed = 0 order by e.id desc limit 1`,
    [topicId],
  );
  return r ? toExam(r) : null;
}

/** A retake cycle for a failed exam, from that exam's snapshot and scores. */
async function saveRetake(db: Db, exam: ExamRow, now: Date, rng: Rng, withOpen: boolean) {
  const [r] = await db.select<{ topic_json: string }>('select topic_json from exams where id = $1', [exam.id]);
  const topic = r.topic_json ? decodeTopic(r.topic_json) : await getTopic(db, exam.topicId);
  if (!topic) return;
  const graded = await db.select<{ exercise_id: string; score: number; passed: number | null }>(
    'select exercise_id, score, passed from exam_items where exam_id = $1',
    [exam.id],
  );
  const items = buildRetake(
    topic,
    // Rows from before 0003 have no `passed`: auto items pass at 1.
    graded.map((g) => ({ exerciseId: g.exercise_id, passed: g.passed === null ? Number(g.score) >= 1 : !!Number(g.passed) })),
    await usedVariants(db, exam.topicId),
    rng,
    withOpen,
  );
  await saveCycle(db, exam.topicId, 'retake', items, now);
}

/**
 * The reveal steps, in order, each safe to run again: (a) cycle finished, (b) topic status,
 * (c) on a fail, a retake cycle unless the topic already has an open one, (d) points, (e) milestones,
 * (f) revealed_at. Paying before (f) means a crash leaves the exam unrevealed and the launch repair
 * runs these again; the unique wallet.exam_id keeps it to one payment.
 */
export async function revealExam(db: Db, examId: number, now: Date, rng: Rng, withOpen = false): Promise<void> {
  const e = await examRow(db, examId);
  if (!e || e.revealedAt) return;
  const at = now.toISOString();
  await db.execute('update cycles set finished_at = coalesce(finished_at, $1) where id = $2', [at, e.cycleId]);
  await db.execute('update topics set status = $1 where id = $2', [e.passed ? 'completed' : 'retake', e.topicId]);
  // A retake left empty by a crash between its two inserts is dropped and built again.
  await dropEmptyOpenCycle(db, e.topicId);
  if (!e.passed && (await openCycleId(db, e.topicId)) === null) await saveRetake(db, e, now, rng, withOpen);
  await payExam(db, e, now);
  await grantMilestones(db, e.id, now, 'exam');
  await db.execute('update exams set revealed_at = $1 where id = $2', [at, examId]);
}

/** The newest revealed exam of the topic whose results weren't opened yet. */
export async function unseenResult(db: Db, topicId: string): Promise<ExamRow | null> {
  const [r] = await db.select<ExamDbRow>(
    `${EXAM_SELECT} where c.topic_id = $1 and e.revealed_at is not null and e.seen_at is null order by e.id desc limit 1`,
    [topicId],
  );
  return r ? toExam(r) : null;
}

export async function markSeen(db: Db, examId: number, now: Date): Promise<void> {
  await db.execute('update exams set seen_at = coalesce(seen_at, $1) where id = $2', [now.toISOString(), examId]);
}

/** Revealed exams of the topic, newest first. */
export async function revealedExams(db: Db, topicId: string): Promise<ExamRow[]> {
  const rows = await db.select<ExamDbRow>(`${EXAM_SELECT} where c.topic_id = $1 and e.revealed_at is not null order by e.id desc`, [topicId]);
  return rows.map(toExam);
}

/** Everything the results view needs. Null for an exam not revealed yet (no spoilers). */
export async function examDetail(db: Db, examId: number): Promise<ExamDetail | null> {
  const exam = await examRow(db, examId);
  if (!exam || !exam.revealedAt) return null;
  const [r] = await db.select<{ topic_json: string }>('select topic_json from exams where id = $1', [examId]);
  const topic = r.topic_json ? decodeTopic(r.topic_json) : await getTopic(db, exam.topicId);
  if (!topic) return null;
  const rows = await db.select<{
    exercise_id: string; variant_index: number; position: number; score: number; answer_json: string | null; passed: number | null; feedback: string | null;
  }>(
    `select ci.exercise_id, ci.variant_index, ci.position, ei.score, ei.passed, ei.feedback, a.answer_json from cycle_items ci
     join exam_items ei on ei.exam_id = $1 and ei.exercise_id = ci.exercise_id
     left join answers a on a.cycle_id = ci.cycle_id and a.exercise_id = ci.exercise_id
     where ci.cycle_id = $2 order by ci.position`,
    [examId, exam.cycleId],
  );
  return {
    exam,
    topic,
    items: rows.map((x) => ({
      exerciseId: x.exercise_id, variantIndex: Number(x.variant_index), position: Number(x.position),
      score: Number(x.score), answer: parseAnswer(x.answer_json),
      passed: x.passed === null ? null : !!Number(x.passed), feedback: x.feedback,
    })),
  };
}

/** Topics with a passed, revealed exam (any kind): what unlocks the next part of a series. */
export async function passedTopicIds(db: Db): Promise<Set<string>> {
  const rows = await db.select<{ topic_id: string }>(
    'select distinct c.topic_id from exams e join cycles c on c.id = e.cycle_id where e.passed = 1 and e.revealed_at is not null',
  );
  return new Set(rows.map((r) => r.topic_id));
}
