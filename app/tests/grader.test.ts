import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import { makeTopic } from './helpers/topics';
import type { Db } from '../src/lib/db/db';
import { mulberry32 } from '../src/lib/study/cycle';
import * as repo from '../src/lib/study/repo';
import { Grader, type Landed } from '../src/lib/study/grader';
import { providerError } from '../src/lib/providers/errors';
import { ALL_KINDS, type CompleteRequest, type ErrorKind, type LLMProvider } from '../src/lib/providers/types';

let db: Db;
let nowMs: number;
const now = () => new Date(nowMs);
let landed: Landed[];
let started: number[];

/** The controller's serial queue, as a plain promise chain. */
function makeSerial() {
  let q: Promise<unknown> = Promise.resolve();
  return <T>(f: () => Promise<T>): Promise<T> => {
    const run = q.then(f);
    q = run.catch(() => {});
    return run;
  };
}
const serial = makeSerial();

/** A provider whose replies are queued: a string, a thrown kind, or a gate to release by hand. */
class FakeProvider implements LLMProvider {
  id = 'fake';
  calls: CompleteRequest[] = [];
  replies: (string | ErrorKind | { gate: Promise<string> })[] = [];
  async complete(req: CompleteRequest): Promise<string> {
    this.calls.push(req);
    const r = this.replies.shift();
    if (r === undefined) throw new Error('no reply queued');
    if (typeof r === 'object') return r.gate;
    if ((ALL_KINDS as readonly string[]).includes(r)) throw providerError(r as ErrorKind);
    return r;
  }
}
let provider: FakeProvider | null;

const VALID = JSON.stringify({ results: [{ id: 'o0', notes: '', points: [1], feedback: 'Well done.' }] });

/** A topic with a0 and o0 in one cycle, both answered, and its exam created (o0 pending). */
async function pendingExam(source: string): Promise<repo.ExamRow> {
  const tid = await repo.studyTopic(db, { source, hash: 'h', topic: makeTopic({ autoCount: 1, openCount: 1 }) }, now(), mulberry32(1), true);
  const cycleId = (await repo.openCycleId(db, tid))!;
  const rows = await db.select<{ exercise_id: string; position: number }>('select exercise_id, position from cycle_items where cycle_id = $1', [cycleId]);
  for (const r of rows) {
    const a = r.exercise_id === 'a0' ? { value: true } : { text: 'my answer' };
    await repo.submitAnswer(db, { cycleId, exerciseId: r.exercise_id, variantIndex: 0, position: r.position, state: 'pending', queuedAt: null }, a, now());
  }
  return repo.createExam(db, cycleId, now(), { modelGrading: true });
}

function makeGrader() {
  return new Grader(db, {
    provider: () => provider,
    now,
    serial,
    onStart: async (id) => {
      started.push(id);
    },
    onLanded: async (l) => {
      landed.push(l);
    },
  });
}

beforeEach(() => {
  db = openTestDb();
  nowMs = new Date(2026, 11, 4, 10).getTime();
  landed = [];
  started = [];
  provider = new FakeProvider();
});

describe('Grader', () => {
  test('grades a pending exam', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    provider!.replies.push(VALID);
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(1);
    expect(await repo.examRow(db, e.id)).toMatchObject({ status: 'done', pendingCount: 0, score: 1 });
    expect(landed).toEqual([{ examId: e.id, graded: true, wasWaiting: false }]);
    expect(started).toEqual([e.id]);
    expect(g.inFlight).toBeNull();
  });

  test('wasWaiting when the phase was over', async () => {
    const e = await pendingExam('a.json');
    await repo.setWaiting(db, e.id);
    const g = makeGrader();
    await g.restart();
    provider!.replies.push(VALID);
    g.poll();
    await g.idle();
    expect(landed).toEqual([{ examId: e.id, graded: true, wasWaiting: true }]);
  });

  test('invalid reply twice: one failed attempt, retried after a minute', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    provider!.replies.push('not json', 'still not json');
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(2); // the call and its one retry
    expect(await repo.examRow(db, e.id)).toMatchObject({ status: 'grading', attempts: 1, lastError: 'invalid_reply', nextRetryAt: new Date(nowMs + 60_000).toISOString() });
    expect(landed).toEqual([{ examId: e.id, graded: false, wasWaiting: false }]);
    nowMs += 59_000;
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(2);
    nowMs += 2_000;
    provider!.replies.push(VALID);
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(3);
    expect((await repo.examRow(db, e.id))!.status).toBe('done');
  });

  test('bad key stops retries until kicked', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    provider!.replies.push('bad_key');
    g.poll();
    await g.idle();
    expect(await repo.examRow(db, e.id)).toMatchObject({ lastError: 'bad_key', nextRetryAt: null, attempts: 1 });
    nowMs += 3_600_000;
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(1);
    await serial(() => g.kick(e.id));
    provider!.replies.push(VALID);
    g.poll();
    await g.idle();
    expect(provider!.calls).toHaveLength(2);
    expect((await repo.examRow(db, e.id))!.status).toBe('done');
  });

  test('no provider: not_configured without a call', async () => {
    const e = await pendingExam('a.json');
    provider = null;
    const g = makeGrader();
    await g.restart();
    g.poll();
    await g.idle();
    expect(await repo.examRow(db, e.id)).toMatchObject({ lastError: 'not_configured', nextRetryAt: null });
  });

  test('one request at a time across exams', async () => {
    const a = await pendingExam('a.json');
    const b = await pendingExam('b.json');
    const g = makeGrader();
    await g.restart();
    let release!: (s: string) => void;
    provider!.replies.push({ gate: new Promise<string>((r) => (release = r)) }, VALID);
    g.poll();
    await vi.waitFor(() => expect(provider!.calls).toHaveLength(1));
    expect(g.inFlight).toBe(a.id);
    g.poll();
    g.poll();
    await new Promise((r) => setTimeout(r, 10));
    expect(provider!.calls).toHaveLength(1);
    release(VALID);
    await g.idle();
    expect(provider!.calls).toHaveLength(2);
    expect(landed.map((l) => l.examId)).toEqual([a.id, b.id]);
  });

  test('poll is cheap when nothing is due', async () => {
    await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    provider!.replies.push('network');
    g.poll();
    await g.idle();
    const spy = vi.spyOn(db, 'select');
    for (let i = 0; i < 10; i++) g.poll();
    await g.idle();
    expect(spy).not.toHaveBeenCalled();
  });

  test('landing after reset is dropped', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    let release!: (s: string) => void;
    provider!.replies.push({ gate: new Promise<string>((r) => (release = r)) });
    g.poll();
    await vi.waitFor(() => expect(provider!.calls).toHaveLength(1));
    await serial(() => repo.resetTopic(db, e.topicId));
    release(VALID);
    await g.idle();
    expect(await db.select('select * from exams')).toHaveLength(0);
    expect(landed).toEqual([]);
  });

  test('landing after the exam was graded another way is dropped', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    let release!: (s: string) => void;
    provider!.replies.push({ gate: new Promise<string>((r) => (release = r)) });
    g.poll();
    await vi.waitFor(() => expect(provider!.calls).toHaveLength(1));
    await serial(() => repo.saveModelGrades(db, e.id, [{ exerciseId: 'o0', score: 0, passed: false, pending: false, feedback: 'X', points: [0] }]));
    release(VALID);
    await g.idle();
    const [it] = await db.select<{ feedback: string }>("select feedback from exam_items where exercise_id = 'o0'");
    expect(it.feedback).toBe('X');
    expect(landed).toEqual([]);
  });
});

describe('Grader: review fixes', () => {
  test('an unexpected failure does not loop: the exam waits a minute', async () => {
    const e = await pendingExam('a.json');
    await db.execute("update exams set topic_json = 'not base64 json'");
    const g = makeGrader();
    await g.restart();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    g.poll();
    const done = await Promise.race([g.idle().then(() => 'idle'), new Promise((r) => setTimeout(() => r('loop'), 300))]);
    expect(done).toBe('idle');
    expect(err.mock.calls.length).toBeLessThan(3);
    err.mockRestore();
    expect(provider!.calls).toHaveLength(0);
    void e;
  });

  test('a kick while a request is out is kept when that request fails', async () => {
    const e = await pendingExam('a.json');
    const g = makeGrader();
    await g.restart();
    let release!: (s: string) => void;
    provider!.replies.push({ gate: new Promise<string>((r) => (release = r)) });
    g.poll();
    await vi.waitFor(() => expect(provider!.calls).toHaveLength(1));
    await serial(() => g.kick()); // a provider was saved meanwhile
    provider!.replies.push('bad_key', VALID); // the request's own retry is refused; then the new key works
    release('{"results": []}'); // unusable → its retry gets bad_key
    await g.idle();
    expect(landed.map((l) => l.graded)).toEqual([false, true]);
    expect(provider!.calls).toHaveLength(3);
    expect((await repo.examRow(db, e.id))!.status).toBe('done');
  });
});
