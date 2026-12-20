// Updates, as the companion window runs them: when to look, what was found, and installing it only
// on a click and only while no exercise, exam or unsaved work is in the way. The panel and the menu show status().
import { UPDATE_RETRY_MS } from '../config';
import type { Db } from '../db/db';
import type { UpdateAction, UpdatePhase, UpdateStatus } from '../panel/protocol';
import { checkDue, isNewer, loadUpdateState, saveUpdateState, type UpdateState } from './state';

/** The Rust side. Failures reject with a kind: `network`, `bad_update`, `failed`. */
export type UpdateApi = {
  /** False in dev builds: they never look for updates. */
  supported: boolean;
  /** The running version. */
  version(): Promise<string>;
  /** The version on offer, or null. */
  check(): Promise<string | null>;
  /** Looks again, then downloads and verifies. The version now ready to install, or null if there is none any more. */
  download(onPct: (n: number) => void): Promise<string | null>;
  /** Starts the installer, which ends the app: it only returns by failing. */
  install(): Promise<void>;
};

export type UpdatesDeps = {
  api: UpdateApi;
  now(): number;
  /** Runs f while no exercise or unsaved work is open and no exam runs, and nothing else can start; false = busy, f not run. */
  whenFree(f: () => Promise<void>): Promise<boolean>;
  onStatus(s: UpdateStatus): void;
};

export class Updates {
  private state: UpdateState = { weekly: true, told: false, lastCheck: null, found: null };
  private version = '';
  private phase: UpdatePhase = 'idle';
  private pct = 0;
  /** The check that is running, shared by everyone who asks meanwhile. */
  private checking: Promise<boolean> | null = null;
  /** A download or install is running. */
  private installing = false;
  /** When the last check started, this session (failed ones wait UPDATE_RETRY_MS). */
  private lastTry: number | null = null;

  constructor(
    private db: Db,
    private deps: UpdatesDeps,
  ) {}

  async start(): Promise<void> {
    this.version = await this.deps.api.version();
    if (this.deps.api.supported) {
      this.state = await loadUpdateState(this.db);
      // Installed meanwhile, by the updater or by hand.
      if (this.state.found && !isNewer(this.state.found, this.version)) await this.save({ found: null });
    }
    this.emit();
  }

  status(): UpdateStatus {
    const { supported } = this.deps.api;
    const { weekly, told, found } = this.state;
    return { supported, version: this.version, weekly, ask: supported && !told, found, phase: this.phase, pct: this.pct };
  }

  /** The automatic check, if one is due. Silent: a failure shows nothing. */
  async tick(): Promise<void> {
    const now = this.deps.now();
    if (!this.deps.api.supported || this.installing || this.checking || !checkDue(this.state, now)) return;
    if (this.lastTry !== null && now >= this.lastTry && now - this.lastTry < UPDATE_RETRY_MS) return;
    await this.check();
  }

  /** The person's choice (bubble, Welcome or the Settings tick). The first check doesn't hold up the caller. */
  async answer(weekly: boolean): Promise<void> {
    if (!this.deps.api.supported) return;
    await this.save({ weekly, told: true });
    this.emit();
    this.tick().catch(() => console.error('updates: check failed'));
  }

  async onAction(a: UpdateAction): Promise<void> {
    if (a.kind === 'hello') {
      // Settings opened: the last check's answer is old news. Why an install stopped isn't: an
      // exercise opened during the download took Settings' place, so nobody has read it yet.
      if (this.phase === 'latest' || this.phase === 'check-failed') this.phase = 'idle';
      this.emit();
      return;
    }
    if (!this.deps.api.supported) return;
    if (a.kind === 'weekly') await this.answer(a.on);
    else if (a.kind === 'check') await this.checkNow();
    else await this.install();
  }

  private async checkNow(): Promise<void> {
    if (this.installing || this.phase === 'checking') return;
    this.show('checking');
    const ok = await this.check();
    this.show(!ok ? 'check-failed' : this.state.found ? 'idle' : 'latest');
  }

  /** Looks once, even when asked twice at the same time. False = it failed. */
  private check(): Promise<boolean> {
    this.checking ??= this.look().finally(() => (this.checking = null));
    return this.checking;
  }

  private async look(): Promise<boolean> {
    this.lastTry = this.deps.now();
    let offer: string | null;
    try {
      offer = await this.deps.api.check();
    } catch {
      return false;
    }
    await this.checked(offer);
    this.emit();
    return true;
  }

  /** Notes what a check found. Not being able to store it only costs an extra check after a restart. */
  private async checked(offer: string | null): Promise<void> {
    const found = offer !== null && isNewer(offer, this.version) ? offer : null;
    await this.save({ lastCheck: this.deps.now(), found }).catch(() => console.error('updates: not saved'));
  }

  private async install(): Promise<void> {
    if (this.installing || this.phase === 'checking') return;
    this.installing = true;
    try {
      if (!(await this.deps.whenFree(async () => {}))) return this.show('busy');
      this.pct = 0;
      this.show('downloading');
      let ready: string | null;
      try {
        ready = await this.deps.api.download((n) => {
          this.pct = n;
          this.emit();
        });
      } catch (e) {
        return this.show(e === 'bad_update' ? 'bad-update' : 'download-failed');
      }
      await this.checked(ready);
      if (!this.state.found) return this.show('latest');
      try {
        // Asked again: an exercise or exam may have started during the download.
        const done = await this.deps.whenFree(async () => {
          this.show('installing');
          await this.deps.api.install();
        });
        if (!done) this.show('busy');
      } catch (e) {
        this.show(e === 'bad_update' ? 'bad-update' : 'install-failed');
      }
    } finally {
      this.installing = false;
    }
  }

  private async save(change: Partial<UpdateState>): Promise<void> {
    this.state = { ...this.state, ...change };
    await saveUpdateState(this.db, this.state);
  }

  private show(phase: UpdatePhase): void {
    this.phase = phase;
    this.emit();
  }

  private emit(): void {
    this.deps.onStatus(this.status());
  }
}
