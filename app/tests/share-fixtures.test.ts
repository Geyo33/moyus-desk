// Share test files in tests/fixtures. Run once with WRITE_SHARE_FIXTURES=1 to
// (re)write them from the solar series; normally this checks they still read back.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { Topic } from '../src/lib/topics/schema';
import { DAMAGED, decodeShare, shareText } from '../src/lib/topics/share';
import { validateTopicText } from '../src/lib/topics/validate';

const dir = fileURLToPath(new URL('./fixtures', import.meta.url));
const read = (f: string) => validateTopicText(readFileSync(`${dir}/${f}`, 'utf8')).topic!;
const SERIES = 'share-solar-series.moyu';
const SINGLE = 'share-single.moyu';
const DAMAGED_FILE = 'share-damaged.moyu';

async function write() {
  const parts: Topic[] = ['series-solar-part1.json', 'series-solar-part2.json'].map((f, i) => {
    const t = read(f);
    return { ...t, meta: { ...t.meta, id: `share-test-solar-${i + 1}` }, series: { ...t.series!, id: 'share-test-solar' } };
  });
  writeFileSync(`${dir}/${SERIES}`, await shareText(parts, 'series'));
  const { series: _, ...single } = parts[0];
  const one: Topic = { ...single, meta: { ...single.meta, id: 'share-test-single', title: 'Solar planets (shared test)' } };
  const text = await shareText([one], 'topic');
  writeFileSync(`${dir}/${SINGLE}`, text);
  const f = JSON.parse(text);
  writeFileSync(`${dir}/${DAMAGED_FILE}`, JSON.stringify({ ...f, data: f.data.slice(0, -8) + 'AAAAAAAA' }, null, 2) + '\n');
}

describe('share test data', () => {
  test('files read back', async () => {
    if (process.env.WRITE_SHARE_FIXTURES === '1' || !existsSync(`${dir}/${SERIES}`)) await write();
    const load = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
    const series = await decodeShare(load(SERIES));
    expect(series.ok && series.kind).toBe('series');
    expect(series.ok && series.topics).toHaveLength(2);
    const single = await decodeShare(load(SINGLE));
    expect(single.ok && single.kind).toBe('topic');
    expect(await decodeShare(load(DAMAGED_FILE))).toEqual({ ok: false, error: DAMAGED });
  });
});
