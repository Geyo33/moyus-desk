import { beforeEach, describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';
import type { Db } from '../src/lib/db/db';
import { deleteDraft, getDraft, saveDraft } from '../src/lib/topics/draftRepo';

const now = new Date(2026, 11, 7, 10);
const draft = { topic: { meta: { title: 'Long one' }, exercises: [{ id: 'e1' }] }, replies: 1 };

describe('import draft', () => {
  let db: Db;
  beforeEach(() => {
    db = openTestDb();
  });

  test('empty gives null', async () => {
    expect(await getDraft(db)).toBeNull();
  });

  test('save then get round-trips', async () => {
    await saveDraft(db, draft, now);
    expect(await getDraft(db)).toEqual(draft);
  });

  test('saving twice keeps one row, the latest', async () => {
    await saveDraft(db, draft, now);
    await saveDraft(db, { ...draft, replies: 2 }, now);
    expect((await db.select<{ n: number }>('select count(*) as n from import_draft'))[0].n).toBe(1);
    expect(await getDraft(db)).toMatchObject({ replies: 2 });
  });

  test('delete gives null', async () => {
    await saveDraft(db, draft, now);
    await deleteDraft(db);
    expect(await getDraft(db)).toBeNull();
  });

  test('a series draft round-trips, with a broken part and a partial', async () => {
    const series = {
      kind: 'series' as const, of: 3,
      parts: { 1: { meta: { title: 'P1' }, exercises: [] }, 2: { broken: true } },
      partial: { part: 3, topic: { meta: { title: 'P3' }, exercises: [{ id: 'x' }] }, replies: 1 },
    };
    await saveDraft(db, series, now);
    expect(await getDraft(db)).toEqual(series);
  });

  test('an old row without kind loads as a topic draft', async () => {
    await db.execute("insert into import_draft (id, json, updated_at) values (1, $1, 'now')", [JSON.stringify({ topic: { meta: {} }, replies: 2 })]);
    expect(await getDraft(db)).toEqual({ topic: { meta: {} }, replies: 2 });
  });

  test('a series row with a bad of or parts is dropped', async () => {
    await db.execute("insert into import_draft (id, json, updated_at) values (1, $1, 'now')", [JSON.stringify({ kind: 'series', of: 1, parts: {}, partial: null })]);
    expect(await getDraft(db)).toBeNull();
    await db.execute('update import_draft set json = $1', [JSON.stringify({ kind: 'series', of: 2, parts: null, partial: null })]);
    expect(await getDraft(db)).toBeNull();
  });

  test('a corrupt row reads as no draft', async () => {
    await db.execute("insert into import_draft (id, json, updated_at) values (1, 'x', 'now')");
    expect(await getDraft(db)).toBeNull();
    await db.execute("update import_draft set json = '{\"replies\":1}'");
    expect(await getDraft(db)).toBeNull();
  });
});
