import { describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import { DEFAULT_SETTINGS, loadSettings, normalizeSetting, saveSetting } from '../src/lib/settings';

describe('settings', () => {
  test('empty table gives defaults', async () => {
    expect(await loadSettings(openTestDb())).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({
      askIntervalMin: 15, pushesPerDay: 40, alwaysOnTop: true, size: 2, debugTag: false, devIntervalSec: null, soundCue: true,
      fastExam: false, boopSound: true, provider: null, providerNoticeSeen: false, providerModels: {}, providerPreset: null,
      createForm: null, pendingCreate: null, onboarded: false,
    });
  });

  test('boop sound is a boolean, on by default', () => {
    expect(normalizeSetting('boopSound', 'x')).toBe(true);
    expect(normalizeSetting('boopSound', false)).toBe(false);
  });

  test('sound cue is a boolean, on by default', async () => {
    expect(normalizeSetting('soundCue', 'x')).toBe(true);
    expect(normalizeSetting('soundCue', false)).toBe(false);
    const db = openTestDb();
    await saveSetting(db, 'soundCue', false);
    expect((await loadSettings(db)).soundCue).toBe(false);
  });

  test('clamps on save', async () => {
    const db = openTestDb();
    expect(await saveSetting(db, 'askIntervalMin', 1)).toBe(1);
    expect(await saveSetting(db, 'askIntervalMin', 0)).toBe(1);
    expect(await saveSetting(db, 'askIntervalMin', 61)).toBe(60);
    expect(await saveSetting(db, 'askIntervalMin', 90)).toBe(60);
    expect(await saveSetting(db, 'askIntervalMin', 12.6)).toBe(13);
    expect(await saveSetting(db, 'pushesPerDay', 0)).toBe(1);
    expect(await saveSetting(db, 'pushesPerDay', 60)).toBe(60);
    expect(await saveSetting(db, 'pushesPerDay', 99)).toBe(60);
    expect(await saveSetting(db, 'pushesPerDay', null)).toBe(null);
    expect(await saveSetting(db, 'pushesPerDay', 'none' as unknown as number)).toBe(40);
    expect(await saveSetting(db, 'devIntervalSec', 1)).toBe(5);
    expect(await saveSetting(db, 'devIntervalSec', null)).toBe(null);
  });

  test('size: css px per sprite px, kept as is within 0.25–8', () => {
    expect(normalizeSetting('size', 1.6)).toBe(1.6);
    for (const bad of ['big', NaN, 0, -1, null]) expect(normalizeSetting('size', bad)).toBe(2);
    expect(normalizeSetting('size', 0.1)).toBe(0.25);
    expect(normalizeSetting('size', 50)).toBe(8);
  });

  test('old scale setting is read once when there is no size', async () => {
    const load = async (rows: string) => {
      const db = openTestDb();
      await db.execute(`insert into settings (key, value) values ${rows}`);
      return (await loadSettings(db)).size;
    };
    expect(await load("('scale', '4')")).toBe(3);
    expect(await load("('scale', '3')")).toBe(2);
    expect(await load("('scale', '4'), ('size', '1.6')")).toBe(1.6);
    expect(await load("('size', '1.6'), ('scale', '4')")).toBe(1.6);
    expect(await load("('scale', '\"big\"')")).toBe(2);
  });

  test('old devFastExam row is read when there is no fastExam', async () => {
    const load = async (rows: string) => {
      const db = openTestDb();
      await db.execute(`insert into settings (key, value) values ${rows}`);
      return (await loadSettings(db)).fastExam;
    };
    expect(await load("('devFastExam', 'true')")).toBe(true);
    expect(await load("('devFastExam', 'true'), ('fastExam', 'false')")).toBe(false);
    expect(await load("('fastExam', 'false'), ('devFastExam', 'true')")).toBe(false);
    expect(await load("('devFastExam', '\"x\"')")).toBe(false);
  });

  test('round trip', async () => {
    const db = openTestDb();
    await saveSetting(db, 'alwaysOnTop', false);
    await saveSetting(db, 'size', 1.6);
    const s = await loadSettings(db);
    expect(s.alwaysOnTop).toBe(false);
    expect(s.size).toBe(1.6);
  });

  test('bad stored value falls back to the default', async () => {
    const db = openTestDb();
    await db.execute("insert into settings (key, value) values ('askIntervalMin', 'not json'), ('size', '\"big\"')");
    const s = await loadSettings(db);
    expect(s.askIntervalMin).toBe(15);
    expect(s.size).toBe(2);
  });

  test('unknown keys ignored', async () => {
    const db = openTestDb();
    await db.execute("insert into settings (key, value) values ('zzz', '1')");
    expect(await loadSettings(db)).not.toHaveProperty('zzz');
  });

  test('provider normalizes; anything else is null', () => {
    expect(normalizeSetting('provider', { kind: 'api', presetId: 'gemini', model: ' m ' })).toEqual({ kind: 'api', presetId: 'gemini', model: 'm' });
    for (const bad of [
      null, 1, 'x', {}, { kind: 'siwc' },
      { kind: 'api', presetId: 'Bad Id', model: 'm' },
      { kind: 'api', presetId: 'gemini', model: '' },
      { kind: 'api', presetId: 'gemini', model: 'x'.repeat(201) },
      { kind: 'api', presetId: 'gemini' },
    ]) {
      expect(normalizeSetting('provider', bad)).toBeNull();
    }
  });

  test('provider: a Sign in with ChatGPT config keeps only its model', () => {
    expect(normalizeSetting('provider', { kind: 'siwc', model: ' gpt-6.2-sol ' })).toEqual({ kind: 'siwc', model: 'gpt-6.2-sol' });
    expect(normalizeSetting('provider', { kind: 'siwc', model: 'm', presetId: 'gemini' })).toEqual({ kind: 'siwc', model: 'm' });
    for (const bad of [{ kind: 'siwc', model: '' }, { kind: 'siwc', model: 3 }, { kind: 'siwc', model: 'x'.repeat(201) }]) {
      expect(normalizeSetting('provider', bad)).toBeNull();
    }
    expect(normalizeSetting('providerModels', { siwc: 'gpt-6.2-sol' })).toEqual({ siwc: 'gpt-6.2-sol' });
  });

  test('providerNoticeSeen is a boolean, off by default', () => {
    expect(normalizeSetting('providerNoticeSeen', 'yes')).toBe(false);
    expect(normalizeSetting('providerNoticeSeen', true)).toBe(true);
  });

  test('providerPreset is a preset id or null', () => {
    expect(normalizeSetting('providerPreset', 'gemini')).toBe('gemini');
    for (const bad of [null, 1, 'Bad Id', '', {}]) expect(normalizeSetting('providerPreset', bad)).toBeNull();
  });

  test('providerModels keeps valid entries only', () => {
    expect(normalizeSetting('providerModels', { gemini: ' gemini-4-neon ', 'Bad Id': 'm', openai: '', mistral: 'x'.repeat(201), kimi: 3 }))
      .toEqual({ gemini: 'gemini-4-neon' });
    for (const bad of [null, 1, 'x', []]) expect(normalizeSetting('providerModels', bad)).toEqual({});
  });

  test('providerModels round-trips through the db', async () => {
    const db = openTestDb();
    await saveSetting(db, 'providerModels', { gemini: 'gemini-4-neon' });
    expect((await loadSettings(db)).providerModels).toEqual({ gemini: 'gemini-4-neon' });
  });

  test('provider round-trips through the db', async () => {
    const db = openTestDb();
    const cfg = { kind: 'api' as const, presetId: 'gemini', model: 'gemini-4-neon' };
    await saveSetting(db, 'provider', cfg);
    await saveSetting(db, 'providerNoticeSeen', true);
    const s = await loadSettings(db);
    expect(s.provider).toEqual(cfg);
    expect(s.providerNoticeSeen).toBe(true);
    await saveSetting(db, 'provider', null);
    expect((await loadSettings(db)).provider).toBeNull();
  });

  const saved = {
    level: 'B1', uiLanguage: 'English', targetLanguage: 'French', material: false,
    exercises: 25, passPercent: 80, site: 'gemini', customUrl: '',
  };

  test('createForm round-trips through the db', async () => {
    const db = openTestDb();
    await saveSetting(db, 'createForm', saved as never);
    expect((await loadSettings(db)).createForm).toEqual(saved);
  });

  test('createForm is clamped, cut and cleaned', () => {
    const n = (o: object) => normalizeSetting('createForm', { ...saved, ...o });
    expect(n({ exercises: 50 })?.exercises).toBe(40);
    expect(n({ exercises: 3 })?.exercises).toBe(10);
    expect(n({ passPercent: 0 })?.passPercent).toBe(1);
    expect(n({ passPercent: 150 })?.passPercent).toBe(100);
    expect(n({ site: 'bing' })?.site).toBe('claude');
    expect(n({ site: 'mistral' })?.site).toBe('mistral');
    expect(n({ site: 'deepseek' })?.site).toBe('deepseek');
    expect(n({ level: 'x'.repeat(70) })?.level).toBe('x'.repeat(60));
    expect(n({ material: 'yes' })?.material).toBe(false);
    expect(n({ subject: 's', openAllowed: true })).toEqual(saved);
    expect(normalizeSetting('createForm', 'x')).toBeNull();
    expect(normalizeSetting('createForm', [])).toBeNull();
    expect(normalizeSetting('createForm', null)).toBeNull();
  });

  const pending = { exercisesPerCycle: 20, passScore: 0.7, subject: 's', at: '2026-12-07T10:00:00.000Z' };

  test('pendingCreate keeps valid values, refuses the rest', () => {
    expect(normalizeSetting('pendingCreate', pending)).toEqual(pending);
    for (const bad of [
      { exercisesPerCycle: 9 }, { exercisesPerCycle: 41 }, { exercisesPerCycle: 20.5 },
      { passScore: 0 }, { passScore: 1.5 }, { at: undefined }, { at: 'yesterday' }, { subject: 3 },
    ]) expect(normalizeSetting('pendingCreate', { ...pending, ...bad }), JSON.stringify(bad)).toBeNull();
    expect(normalizeSetting('pendingCreate', 'x')).toBeNull();
  });

  test('pendingCreate: a broken row reads as null', async () => {
    const db = openTestDb();
    await db.execute("insert into settings (key, value) values ('pendingCreate', '{oops')");
    expect((await loadSettings(db)).pendingCreate).toBeNull();
    await saveSetting(db, 'pendingCreate', pending);
    expect((await loadSettings(db)).pendingCreate).toEqual(pending);
    await saveSetting(db, 'pendingCreate', null);
    expect((await loadSettings(db)).pendingCreate).toBeNull();
  });
});
