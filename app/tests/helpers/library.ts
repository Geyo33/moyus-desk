// Every library row, series parts included, in list order (tests look rows up by source or title).
import type { LibraryEntry, LibraryRow } from '../../src/lib/topics/library';

export function libraryRows(entries: LibraryEntry[]): LibraryRow[] {
  return entries.flatMap((e) => (e.kind === 'topic' ? [e.row] : e.parts.flatMap((p) => (p.kind === 'part' ? [p.row] : []))));
}
