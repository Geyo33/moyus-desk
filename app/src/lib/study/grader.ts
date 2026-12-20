// Sends exams' pending items to the model, one request at a time, with backoff (core spec §
// Grading). Runs in the companion window. A provider call can take minutes, so it
// never runs inside the controller's serial queue; only the DB reads and writes around it do.
import type { Db } from '../db/db';
import { gradeBatch } from '../grading/run';
import { ProviderError, type ErrorKind, type LLMProvider } from '../providers/types';
import { nextRetryAt } from './backoff';
import { applyResults, toGradeBatch, type ExamInput } from './modelBatch';
import * as repo from './repo';
import type { Topic } from '../topics/schema';

/** wasWaiting: the exam's status was 'waiting' (phase over) when the attempt landed. */
export type Landed = { examId: number; graded: boolean; wasWaiting: boolean };

type Opts = {
  provider: () => LLMProvider | null;
  now: () => Date;
  /** The controller's serial queue: every DB read/write of an attempt runs through it. */
  serial: <T>(f: () => Promise<T>) => Promise<T>;
  /** A request is about to be sent (inside serial): `inFlight` is set. */
  onStart?: (examId: number) => Promise<void>;
  /** After each attempt's result is saved (inside serial). Not called for a dropped result. */
  onLanded: (l: Landed) => Promise<void>;
  /** Topic ids whose exams are left alone (a release build's hidden dev topics). */
  skipTopics?: () => Promise<Set<string>>;
};

type Outcome = { ok: true; results: Awaited<ReturnType<typeof gradeBatch>> } | { ok: false; kind: ErrorKind; retryAfterSec?: number };

export class Grader {
  /** Earliest `next_retry_at` of the ungraded exams (ms), as of the last refresh; null = none. */
  private dueAt: number | null = null;
  private flight: Promise<void> | null = null;
  private flying: number | null = null;
  /** A kick for the exam in flight arrived while it was out: a failure then retries at once. */
  private kickedInFlight = false;

  constructor(
    private db: Db,
    private opts: Opts,
  ) {}

  /** The exam whose request is in flight, if any. */
  get inFlight(): number | null {
    return this.flying;
  }

  /** Launch: every ungraded exam is due now and its backoff starts over. Call inside serial. */
  async restart(): Promise<void> {
    await repo.makeDue(this.db, this.opts.now(), undefined, true);
    await this.refreshDue();
  }

  /** Retry now: one exam, or all of them (a provider was saved: their backoff starts over). Call inside serial. */
  async kick(examId?: number): Promise<void> {
    if (this.flying !== null && (examId === undefined || examId === this.flying)) this.kickedInFlight = true;
    await repo.makeDue(this.db, this.opts.now(), examId, examId === undefined);
    await this.refreshDue();
  }

  /** Starts the next due attempt if none is in flight. Never waits for the provider. */
  poll(): void {
    if (this.flight || this.dueAt === null || this.opts.now().getTime() < this.dueAt) return;
    this.flight = this.attempt()
      .catch((e) => {
        console.error('grading attempt failed', e instanceof Error ? e.name : 'error');
        this.holdOff(); // never loop on a failure that isn't the provider's
      })
      .finally(() => {
        this.flight = null;
        this.flying = null;
        this.poll(); // the next due exam, if any
      });
  }

  /** Resolves once no attempt is in flight (including attempts started by a landing). */
  async idle(): Promise<void> {
    while (this.flight) await this.flight;
  }

  /** Nothing is tried for a minute (until a kick or a landing refreshes the due time). */
  private holdOff() {
    this.dueAt = this.opts.now().getTime() + 60_000;
  }

  /** Ungraded exams this grader may work on. */
  private async ungraded(): Promise<repo.ExamRow[]> {
    const skip = (await this.opts.skipTopics?.()) ?? new Set<string>();
    return (await repo.ungradedExams(this.db)).filter((e) => !skip.has(e.topicId));
  }

  private async refreshDue() {
    const times = (await this.ungraded()).flatMap((e) => (e.nextRetryAt ? [Date.parse(e.nextRetryAt)] : []));
    this.dueAt = times.length ? Math.min(...times) : null;
  }

  private async attempt(): Promise<void> {
    const job = await this.opts.serial(async () => {
      const nowMs = this.opts.now().getTime();
      const due = (await this.ungraded()).find((e) => e.nextRetryAt !== null && Date.parse(e.nextRetryAt) <= nowMs);
      if (!due) {
        await this.refreshDue();
        return null;
      }
      const input = await repo.pendingInputs(this.db, due.id);
      if (!input) {
        // Ungraded with nothing pending (shouldn't happen): finish it rather than loop on it.
        const row = await repo.saveModelGrades(this.db, due.id, []);
        if (row?.status === 'done') {
          await this.refreshDue();
          await this.opts.onLanded({ examId: due.id, graded: true, wasWaiting: due.status === 'waiting' });
        } else {
          this.holdOff(); // its topic is gone: nothing to send, don't spin on it
        }
        return null;
      }
      this.flying = due.id;
      this.kickedInFlight = false;
      await this.opts.onStart?.(due.id);
      return { examId: due.id, ...input };
    });
    if (!job) return;

    const outcome = await this.send(job.topic, job.items);

    await this.opts.serial(async () => {
      this.flying = null;
      const row = await repo.examRow(this.db, job.examId);
      const now = await repo.pendingInputs(this.db, job.examId);
      // Reset, graded meanwhile, or another set of pending items: this result is stale.
      const same = now !== null && now.items.map((i) => i.exerciseId).join() === job.items.map((i) => i.exerciseId).join();
      if (!row || !same) {
        await this.refreshDue();
        return;
      }
      const wasWaiting = row.status === 'waiting';
      if (outcome.ok) {
        await repo.saveModelGrades(this.db, job.examId, applyResults(job.topic, job.items, outcome.results));
      } else {
        const attempts = row.attempts + 1;
        // A retry or a provider save during the request: try again now with what the user set.
        const next = this.kickedInFlight ? this.opts.now() : nextRetryAt(attempts, outcome.kind, outcome.retryAfterSec, this.opts.now());
        await repo.scheduleRetry(this.db, job.examId, { attempts, nextRetryAt: next, lastError: outcome.kind });
      }
      await this.refreshDue();
      await this.opts.onLanded({ examId: job.examId, graded: outcome.ok, wasWaiting });
    });
  }

  /** The request itself (outside serial). Never throws. */
  private async send(topic: Topic, items: ExamInput[]): Promise<Outcome> {
    const p = this.opts.provider();
    if (!p) return { ok: false, kind: 'not_configured' };
    try {
      const results = await gradeBatch(p, toGradeBatch(topic, items));
      applyResults(topic, items, results); // throws if a result is missing: treated as an invalid reply
      return { ok: true, results };
    } catch (e) {
      if (e instanceof ProviderError) return { ok: false, kind: e.kind, retryAfterSec: e.retryAfterSec };
      return { ok: false, kind: e instanceof Error && e.message.endsWith('no result') ? 'invalid_reply' : 'network' };
    }
  }
}
