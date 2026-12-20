// Db over node:sqlite for tests: in-memory, every migration applied in file order.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Db } from '../../src/lib/db/db';

const MIGRATIONS = fileURLToPath(new URL('../../src-tauri/migrations/', import.meta.url));

/** $1 → ?1 so positional arguments bind the way the sql plugin binds them. */
const toNumbered = (sql: string) => sql.replace(/\$(\d+)/g, '?$1');

const migrationFiles = () => readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
const migrationNumber = (f: string) => Number(/^(\d+)_/.exec(f)![1]);

/** `upTo`: apply migrations up to that number only; `migrate(n)` applies the later ones up to n. */
export function openTestDb(o: { upTo?: number } = {}): Db & { migrate(upTo: number): void } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  let applied = 0;
  const migrate = (upTo: number) => {
    for (const f of migrationFiles()) {
      const n = migrationNumber(f);
      if (n > applied && n <= upTo) raw.exec(readFileSync(MIGRATIONS + f, 'utf8'));
    }
    applied = Math.max(applied, upTo);
  };
  migrate(o.upTo ?? Infinity);
  return {
    migrate,
    async execute(sql, params = []) {
      const r = raw.prepare(toNumbered(sql)).run(...(params as SQLInputValue[]));
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return raw.prepare(toNumbered(sql)).all(...(params as SQLInputValue[])) as T[];
    },
  };
}
