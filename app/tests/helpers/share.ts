// Share-file test helpers.
import type { Topic } from '../../src/lib/topics/schema';
import { makeTopic } from './topics';

/** Every key a share file's header may have (format `moyus-desk/share` v1). */
export const HEADER_KEYS = [
  'format', 'version', 'kind', 'shareId', 'hash', 'title', 'description', 'level', 'uiLanguage', 'targetLanguage',
  'sources', 'offline', 'counts', 'parts', 'data',
];

/** Part n of a series (auto only, ids t<n>). */
export function part(n: number, of: number, seriesId = 'S1', title = `Part ${n}`): Topic {
  return { ...makeTopic({ id: `t${n}`, title, openCount: 0 }), series: { id: seriesId, part: n, of } };
}
