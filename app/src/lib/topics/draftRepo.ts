// The import screen's draft: a long topic waiting for its next reply (table `import_draft`, one row).
import type { Db } from '../db/db';
import type { Draft } from './importer';
import type { SeriesDraft } from './series';

/** A long topic (the oldest rows have no `kind`) or a series being collected. */
export type StoredDraft = Draft | SeriesDraft;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function valid(d: unknown): d is StoredDraft {
  if (!isObj(d)) return false;
  if (d.kind === 'series') {
    const p = d.partial;
    const partialOk = p === null || (isObj(p) && Number.isInteger(p.part) && isObj(p.topic) && Number.isInteger(p.replies));
    return Number.isInteger(d.of) && (d.of as number) > 1 && isObj(d.parts) && partialOk;
  }
  return isObj(d.topic) && Number.isInteger(d.replies);
}

export async function getDraft(db: Db): Promise<StoredDraft | null> {
  const [row] = await db.select<{ json: string }>('select json from import_draft where id = 1');
  if (!row) return null;
  try {
    const d: unknown = JSON.parse(row.json);
    return valid(d) ? d : null;
  } catch {
    return null;
  }
}

export async function saveDraft(db: Db, d: StoredDraft, now: Date): Promise<void> {
  await db.execute(
    'insert into import_draft (id, json, updated_at) values (1, $1, $2) on conflict(id) do update set json = excluded.json, updated_at = excluded.updated_at',
    [JSON.stringify(d), now.toISOString()],
  );
}

export async function deleteDraft(db: Db): Promise<void> {
  await db.execute('delete from import_draft where id = 1');
}
