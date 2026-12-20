import { describe, expect, test } from 'vitest';
import { openTestDb } from './helpers/nodeDb';

const M1_TABLES = [
  'topics', 'cycles', 'cycle_items', 'answers', 'exams', 'exam_items',
  'wallet', 'inventory', 'milestones', 'activity_days', 'settings',
];

describe('schema', () => {
  test('creates every table', async () => {
    const db = openTestDb();
    const rows = await db.select<{ name: string }>("select name from sqlite_master where type = 'table'");
    const names = rows.map((r) => r.name);
    for (const t of M1_TABLES) expect(names).toContain(t);
  });

  test('rejects a bad topic status', async () => {
    const db = openTestDb();
    await expect(
      db.execute(
        "insert into topics (id, title, source, status, json, imported_at) values ($1, $2, $3, 'done', '{}', $4)",
        ['t1', 'T', 'builtin:x', '2026-11-22T00:00:00Z'],
      ),
    ).rejects.toThrow();
  });

  test('$N placeholders bind in order', async () => {
    const db = openTestDb();
    await db.execute('insert into settings (key, value) values ($1, $2)', ['a', '1']);
    const rows = await db.select<{ value: string }>('select value from settings where key = $1', ['a']);
    expect(rows).toEqual([{ value: '1' }]);
  });
});

describe('migration 0002', () => {
  test('adds exam progress columns with defaults', async () => {
    const db = openTestDb();
    const cols = (await db.select<{ name: string }>("select name from pragma_table_info('exams')")).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['exam_ms', 'revealed_at', 'seen_at', 'topic_json']));
    await db.execute("insert into topics (id, title, source, json, imported_at) values ('t', 'T', 's', '{}', 'x')");
    await db.execute("insert into cycles (topic_id, kind, started_at) values ('t', 'first', 'x')");
    await db.execute("insert into exams (cycle_id, status) values (1, 'done')");
    const [e] = await db.select<{ exam_ms: number; revealed_at: string | null }>('select exam_ms, revealed_at from exams');
    expect(e).toEqual({ exam_ms: 0, revealed_at: null });
  });
});

describe('migration 0004', () => {
  const cols = async (db: ReturnType<typeof openTestDb>, t: string) =>
    (await db.select<{ name: string }>(`select name from pragma_table_info('${t}')`)).map((c) => c.name);

  test('adds ledger and milestone columns', async () => {
    const db = openTestDb();
    expect(await cols(db, 'wallet')).toEqual(expect.arrayContaining(['exam_id', 'item_id']));
    expect(await cols(db, 'milestones')).toEqual(expect.arrayContaining(['exam_id']));
  });

  test('an exam pays at most one wallet row', async () => {
    const db = openTestDb();
    const ins = (examId: number | null) =>
      db.execute("insert into wallet (delta, reason, exam_id, at) values (10, 'exam', $1, 'x')", [examId]);
    await ins(1);
    await expect(ins(1)).rejects.toThrow();
    await ins(null);
    await ins(null);
    const [{ n }] = await db.select<{ n: number }>('select count(*) as n from wallet');
    expect(Number(n)).toBe(3);
  });
});
