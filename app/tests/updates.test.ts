import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import type { UpdateStatus } from '../src/lib/panel/protocol';
import { loadUpdateState, saveUpdateState } from '../src/lib/update/state';
import { Updates, type UpdateApi } from '../src/lib/update/updates';

const HOUR = 3_600_000;

class FakeApi implements UpdateApi {
  supported = true;
  current = '0.2.0';
  offer: string | null = null;
  /** Error kinds to reject with. */
  checkError: string | null = null;
  downloadError: string | null = null;
  installError: string | null = null;
  checks = 0;
  downloads = 0;
  installs = 0;
  /** Awaited inside check and download, so a test can act in the middle. */
  duringCheck: () => Promise<void> = async () => {};
  duringDownload: () => Promise<void> = async () => {};
  async version() { return this.current; }
  async check() {
    this.checks++;
    await this.duringCheck();
    if (this.checkError) throw this.checkError;
    return this.offer;
  }
  async download(onPct: (n: number) => void) {
    this.downloads++;
    onPct(40);
    await this.duringDownload();
    onPct(100);
    if (this.downloadError) throw this.downloadError;
    return this.offer;
  }
  async install() {
    this.installs++;
    if (this.installError) throw this.installError;
  }
}

let db: Db;
let api: FakeApi;
let now: number;
let busy: boolean;
let insideFree: boolean;
let seen: UpdateStatus[];
let u: Updates;

async function make() {
  u = new Updates(db, {
    api,
    now: () => now,
    whenFree: async (f) => {
      if (busy) return false;
      insideFree = true;
      try {
        await f();
      } finally {
        insideFree = false;
      }
      return true;
    },
    onStatus: (s) => void seen.push(s),
  });
  await u.start();
}
const told = (o = {}) => saveUpdateState(db, { weekly: true, told: true, lastCheck: null, found: null, ...o });
/** Already checked an hour ago and 0.2.1 was found. */
const found = () => told({ lastCheck: now - HOUR, found: '0.2.1' });

beforeEach(() => {
  db = openTestDb();
  api = new FakeApi();
  now = Date.UTC(2026, 11, 20);
  busy = false;
  insideFree = false;
  seen = [];
});

describe('automatic check', () => {
  test('never before the person was told', async () => {
    await make();
    await u.tick();
    expect(api.checks).toBe(0);
    expect(u.status()).toMatchObject({ ask: true, weekly: true, version: '0.2.0' });
  });

  test('answering OK checks at once, without making the caller wait for it', async () => {
    await make();
    let finish = () => {};
    api.duringCheck = () => new Promise<void>((ok) => (finish = ok));
    await u.answer(true);
    expect(u.status().ask).toBe(false);
    await vi.waitFor(() => expect(api.checks).toBe(1));
    finish();
    await vi.waitFor(async () => expect((await loadUpdateState(db)).lastCheck).toBe(now));
  });

  test('answering Turn off never checks and is remembered', async () => {
    await make();
    await u.answer(false);
    await u.tick();
    expect(api.checks).toBe(0);
    await make();
    expect(u.status()).toMatchObject({ ask: false, weekly: false });
  });

  test('a found version is remembered by the next start', async () => {
    await told();
    api.offer = '0.2.1';
    await make();
    await u.tick();
    expect(u.status().found).toBe('0.2.1');
    await make();
    expect(u.status().found).toBe('0.2.1');
    expect(api.checks).toBe(1);
  });

  test.each(['0.2.1', '0.3.0'])('a found version is forgotten once %s runs', async (v) => {
    await found();
    api.current = v;
    await make();
    expect(u.status().found).toBeNull();
    expect((await loadUpdateState(db)).found).toBeNull();
  });

  test('a failure is silent and tried again after 24 h', async () => {
    await told();
    api.checkError = 'network';
    await make();
    await u.tick();
    expect(u.status().phase).toBe('idle');
    expect((await loadUpdateState(db)).lastCheck).toBeNull();
    now += 23 * HOUR;
    await u.tick();
    expect(api.checks).toBe(1);
    now += HOUR;
    await u.tick();
    expect(api.checks).toBe(2);
  });

  test('the offered version must be newer and plain', async () => {
    await told();
    await make();
    for (const v of ['0.2.0', '0.1.9', '0.3.0-beta']) {
      api.offer = v;
      await u.onAction({ kind: 'check' });
      expect(u.status().found).toBeNull();
    }
  });
});

describe('Check now', () => {
  test('nothing new: latest, the date is saved, and an unanswered question stays', async () => {
    await make();
    await u.onAction({ kind: 'check' });
    expect(u.status()).toMatchObject({ phase: 'latest', found: null, ask: true });
    expect((await loadUpdateState(db)).lastCheck).toBe(now);
    expect(seen.map((s) => s.phase)).toContain('checking');
  });

  test('a failure says so', async () => {
    await make();
    api.checkError = 'network';
    await u.onAction({ kind: 'check' });
    expect(u.status().phase).toBe('check-failed');
  });

  test('during an automatic check it joins it, and shows the outcome', async () => {
    await told();
    await make();
    let finish = () => {};
    api.duringCheck = () => new Promise<void>((ok) => (finish = ok));
    const auto = u.tick();
    const manual = u.onAction({ kind: 'check' });
    expect(u.status().phase).toBe('checking');
    finish();
    await Promise.all([auto, manual]);
    expect(api.checks).toBe(1);
    expect(u.status().phase).toBe('latest');
  });

  test('ignored while a download runs', async () => {
    await found();
    api.offer = '0.2.1';
    await make();
    api.duringDownload = async () => {
      await u.onAction({ kind: 'check' });
      now += 8 * 24 * HOUR;
      await u.tick();
      expect(u.status().phase).toBe('downloading');
    };
    await u.onAction({ kind: 'install' });
    expect(api.checks).toBe(0);
  });

  test('a message is gone when Settings opens again; a running download is not', async () => {
    await make();
    await u.onAction({ kind: 'check' });
    await u.onAction({ kind: 'hello' });
    expect(u.status().phase).toBe('idle');
    await found();
    api.offer = '0.2.1';
    await make();
    api.duringDownload = async () => {
      await u.onAction({ kind: 'hello' });
      expect(u.status()).toMatchObject({ phase: 'downloading', pct: 40 });
    };
    await u.onAction({ kind: 'install' });
    expect(api.downloads).toBe(1);
  });
});

describe('Install', () => {
  beforeEach(async () => {
    await found();
    api.offer = '0.2.1';
    await make();
    seen = [];
  });

  test('downloads, then installs while nothing else can run', async () => {
    const plain = api.install.bind(api);
    api.install = async () => {
      expect(insideFree).toBe(true);
      expect(u.status().phase).toBe('installing');
      await plain();
    };
    await u.onAction({ kind: 'install' });
    expect(api.installs).toBe(1);
    expect(seen.filter((s) => s.phase === 'downloading').map((s) => s.pct)).toEqual([0, 40, 100]);
  });

  test('refused at the click while busy: nothing is downloaded', async () => {
    busy = true;
    await u.onAction({ kind: 'install' });
    expect(u.status().phase).toBe('busy');
    expect(api.downloads).toBe(0);
  });

  test('busy once the download is done: not installed, and the next click installs', async () => {
    api.duringDownload = async () => void (busy = true);
    await u.onAction({ kind: 'install' });
    expect(u.status().phase).toBe('busy');
    expect(api.installs).toBe(0);
    busy = false;
    api.duringDownload = async () => {};
    await u.onAction({ kind: 'install' });
    expect(api.installs).toBe(1);
  });

  test.each([
    ['network', 'download-failed'],
    ['failed', 'download-failed'],
    ['bad_update', 'bad-update'],
  ])('a download that ends in %s shows %s', async (kind, phase) => {
    api.downloadError = kind;
    await u.onAction({ kind: 'install' });
    expect(u.status()).toMatchObject({ phase, found: '0.2.1' });
    expect(api.installs).toBe(0);
  });

  test('an installer that does not start', async () => {
    api.installError = 'failed';
    await u.onAction({ kind: 'install' });
    expect(u.status().phase).toBe('install-failed');
    api.installError = null;
    await u.onAction({ kind: 'install' });
    expect(api.installs).toBe(2);
  });

  test('the installer refusing the signature', async () => {
    api.installError = 'bad_update';
    await u.onAction({ kind: 'install' });
    expect(u.status().phase).toBe('bad-update');
  });

  test('the update is gone', async () => {
    api.offer = null;
    await u.onAction({ kind: 'install' });
    expect(u.status()).toMatchObject({ phase: 'latest', found: null });
    expect(api.installs).toBe(0);
  });

  test('an even newer version replaces the one found', async () => {
    api.offer = '0.2.2';
    await u.onAction({ kind: 'install' });
    expect(u.status().found).toBe('0.2.2');
    expect(api.installs).toBe(1);
  });

  test('why an install stopped is still there when Settings opens again (the exercise took its place)', async () => {
    api.duringDownload = async () => void (busy = true);
    await u.onAction({ kind: 'install' });
    await u.onAction({ kind: 'hello' });
    expect(u.status().phase).toBe('busy');
  });

  test('a second click during the download does nothing', async () => {
    api.duringDownload = () => u.onAction({ kind: 'install' });
    await u.onAction({ kind: 'install' });
    expect(api.downloads).toBe(1);
    expect(api.installs).toBe(1);
  });
});

describe('the database refuses a write (full disk)', () => {
  beforeEach(async () => {
    await told();
    api.offer = '0.2.1';
    await make();
    db.execute = async () => {
      throw new Error('disk full');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    return () => void vi.restoreAllMocks();
  });

  test('Check now still ends and shows what it found', async () => {
    await u.onAction({ kind: 'check' });
    expect(u.status()).toMatchObject({ phase: 'idle', found: '0.2.1' });
  });

  test('an install still goes through', async () => {
    await u.onAction({ kind: 'install' });
    expect(api.installs).toBe(1);
  });
});

test('dev builds: nothing is asked, checked, installed or saved', async () => {
  api.supported = false;
  await make();
  await u.answer(true);
  await u.tick();
  await u.onAction({ kind: 'check' });
  await u.onAction({ kind: 'install' });
  await u.onAction({ kind: 'weekly', on: false });
  expect(u.status()).toMatchObject({ supported: false, ask: false, found: null, phase: 'idle', version: '0.2.0' });
  expect([api.checks, api.downloads, api.installs]).toEqual([0, 0, 0]);
  expect(await db.select("select * from settings where key = 'updates'")).toEqual([]);
});

test('the Settings tick counts as being told', async () => {
  await make();
  seen = [];
  await u.onAction({ kind: 'weekly', on: false });
  expect(seen.at(-1)).toMatchObject({ weekly: false, ask: false });
});
