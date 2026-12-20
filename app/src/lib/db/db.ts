// The app's only door to SQLite. SQL uses $1, $2… placeholders (the sql plugin's style).
// In tests the same interface runs on node:sqlite (tests/helpers/nodeDb.ts).
import Database from '@tauri-apps/plugin-sql';

export interface Db {
  execute(sql: string, params?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Must match the URL the Rust side registers its migrations under. */
export const DB_URL = 'sqlite:moyus-desk.db';

export async function openDb(): Promise<Db> {
  return Database.load(DB_URL);
}
