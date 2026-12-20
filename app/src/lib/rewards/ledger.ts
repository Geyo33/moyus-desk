// The points ledger and milestone grants (game-design spec § Rewards and shop). No transactions: every write is
// safe to run twice (unique wallet.exam_id, insert or ignore), so a crash is repaired by running
// the same steps again.
import type { Db } from '../db/db';
import type { ExamRow } from '../study/repo';
import { MILESTONES, type MilestoneRule } from './milestones';
import { examPoints } from './points';
import { decodeTopic } from '../topics/encode';

type PayableExam = Pick<ExamRow, 'id' | 'kind' | 'passed' | 'score' | 'itemCount'>;

/** Passed first rounds and retakes pay once; replays and fails get points 0 and no row. */
export async function payExam(db: Db, exam: PayableExam, now: Date): Promise<void> {
  const pays = exam.passed && exam.kind !== 'replay';
  const pts = pays ? examPoints(exam.score, exam.itemCount) : 0;
  if (pays) {
    await db.execute("insert or ignore into wallet (delta, reason, exam_id, at) values ($1, 'exam', $2, $3)", [
      pts, exam.id, now.toISOString(),
    ]);
  }
  await db.execute('update exams set points = $1 where id = $2', [pts, exam.id]);
  if (pays) await payFirstPassBonus(db, now);
}

/** Points of the one-time bonus on the first exam that ever paid (game-design spec § Rewards). */
export const FIRST_PASS_BONUS = 30;

/**
 * Pays the bonus to the exam with the profile's earliest exam payment, unless a bonus row exists
 * (paid, or marked used by the migration on profiles that passed before it). Safe to run twice.
 */
async function payFirstPassBonus(db: Db, now: Date): Promise<void> {
  await db.execute(
    `insert or ignore into wallet (delta, reason, bonus_exam_id, at)
     select $1, 'first_pass_bonus', exam_id, $2 from wallet where exam_id is not null
       and not exists (select 1 from wallet where reason = 'first_pass_bonus')
     order by id limit 1`,
    [FIRST_PASS_BONUS, now.toISOString()],
  );
}

/** The bonus this exam earned, or null. */
export async function bonusFor(db: Db, examId: number): Promise<number | null> {
  const [r] = await db.select<{ delta: number }>("select delta from wallet where reason = 'first_pass_bonus' and bonus_exam_id = $1 and delta > 0", [examId]);
  return r ? Number(r.delta) : null;
}

/** What the milestone rules count: passed (paying) exams, perfect ones, activity days, the best series. */
export async function milestoneCounts(db: Db) {
  const [r] = await db.select<{ passed: number; perfect: number; days: number }>(
    `select (select count(*) from wallet where exam_id is not null) as passed,
       (select count(*) from wallet w join exams e on e.id = w.exam_id where e.score >= 1) as perfect,
       (select count(*) from activity_days) as days`,
  );
  return { passed: Number(r.passed), perfect: Number(r.perfect), days: Number(r.days), series: await bestSeries(db) };
}

/**
 * The series with the most parts paid (a first round or retake passed): `have` of its `need` parts.
 * Read from the stored snapshots, which follow hand edits (the series columns are set once).
 */
async function bestSeries(db: Db): Promise<{ have: number; need: number }> {
  const rows = await db.select<{ json: string; paid: number }>(
    `select t.json, exists (select 1 from wallet w join exams e on e.id = w.exam_id join cycles c on c.id = e.cycle_id
       where c.topic_id = t.id) as paid from topics t`,
  );
  const series = new Map<string, { parts: Set<number>; of: number }>();
  for (const row of rows) {
    if (!Number(row.paid)) continue;
    let s;
    try {
      s = decodeTopic(row.json).series;
    } catch {
      continue;
    }
    if (!s?.id) continue;
    const e = series.get(s.id) ?? { parts: new Set<number>(), of: 0 };
    e.parts.add(s.part);
    e.of = Math.max(e.of, s.of);
    series.set(s.id, e);
  }
  let best = { have: 0, need: 1 };
  for (const e of series.values()) {
    const have = [...e.parts].filter((p) => p <= e.of).length;
    if (have / e.of > best.have / best.need || (have / e.of === best.have / best.need && have > best.have)) best = { have, need: e.of };
  }
  return best;
}

function met(rule: MilestoneRule, c: Awaited<ReturnType<typeof milestoneCounts>>): boolean {
  if (rule.kind === 'passed') return c.passed >= rule.need;
  if (rule.kind === 'perfect') return c.perfect >= 1;
  if (rule.kind === 'series') return c.series.need > 1 && c.series.have >= c.series.need;
  return c.days >= rule.need;
}

/** Which rules a path checks: a reveal only exam rules (so it never claims the 7-day unlock),
 * an answer only the days rule (so it never takes an exam's unlock), back-pay all. */
export type MilestoneScope = 'exam' | 'days' | 'all';
const inScope = (rule: MilestoneRule, scope: MilestoneScope) => scope === 'all' || (scope === 'days') === (rule.kind === 'days');

/**
 * Grants every milestone in scope whose rule is met: the item first, then the milestone row, so a
 * crash between them still reports the unlock next time. Returns the ids unlocked by this call.
 */
export async function grantMilestones(db: Db, examId: number | null, now: Date, scope: MilestoneScope = 'all'): Promise<string[]> {
  const c = await milestoneCounts(db);
  const at = now.toISOString();
  const fresh: string[] = [];
  for (const m of MILESTONES) {
    if (!inScope(m.rule, scope) || !met(m.rule, c)) continue;
    await db.execute('insert or ignore into inventory (item_id, owned_at, equipped) values ($1, $2, 0)', [m.itemId, at]);
    const r = await db.execute('insert or ignore into milestones (milestone_id, unlocked_at, exam_id) values ($1, $2, $3)', [
      m.id, at, examId,
    ]);
    if (r.rowsAffected === 1) fresh.push(m.id);
  }
  return fresh;
}

/** Names of the milestones this exam unlocked, in milestone order. */
export async function unlockedBy(db: Db, examId: number): Promise<string[]> {
  const rows = await db.select<{ milestone_id: string }>('select milestone_id from milestones where exam_id = $1', [examId]);
  const ids = new Set(rows.map((r) => r.milestone_id));
  return MILESTONES.filter((m) => ids.has(m.id)).map((m) => m.name);
}

export async function balance(db: Db): Promise<number> {
  const [r] = await db.select<{ b: number }>('select coalesce(sum(delta), 0) as b from wallet');
  return Number(r.b);
}

/** Dev builds: free points for testing. Returns the new balance. */
export async function addDevPoints(db: Db, delta: number, now: Date): Promise<number> {
  await db.execute("insert into wallet (delta, reason, at) values ($1, 'dev', $2)", [delta, now.toISOString()]);
  return balance(db);
}

/**
 * Launch repair: pays every revealed, passed, non-replay exam that has no wallet row (exams from
 * before points existed, or a crash leftover), then grants what's due. Safe to run at every launch.
 */
export async function backPay(db: Db, now: Date): Promise<void> {
  const rows = await db.select<{ id: number; kind: ExamRow['kind']; score: number; item_count: number }>(
    `select e.id, c.kind, e.score, (select count(*) from exam_items where exam_id = e.id) as item_count
     from exams e join cycles c on c.id = e.cycle_id
     where e.revealed_at is not null and e.passed = 1 and c.kind != 'replay'
       and not exists (select 1 from wallet w where w.exam_id = e.id)`,
  );
  for (const r of rows) {
    await payExam(db, { id: Number(r.id), kind: r.kind, passed: true, score: Number(r.score), itemCount: Number(r.item_count) }, now);
  }
  // A crash between an exam's payment and its bonus.
  await payFirstPassBonus(db, now);
  await grantMilestones(db, null, now);
}
