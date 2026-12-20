import { describe, expect, test, vi } from 'vitest';
import { exportTopic, type ShareApi } from '../src/lib/panel/shareApi';
import { decodeShare } from '../src/lib/topics/share';
import { HEADER_KEYS } from './helpers/share';
import { makeTopic } from './helpers/topics';

const t = makeTopic({ id: 'a', title: 'Solar' });
const api = (path: string | null): ShareApi & { writeShare: ReturnType<typeof vi.fn> } => ({
  listFiles: vi.fn(async () => [{ name: 'Solar.json', text: JSON.stringify(t) }]),
  pickSavePath: vi.fn(async () => path),
  writeShare: vi.fn(async () => {}),
});

describe('exportTopic', () => {
  test('writes to the picked path and says where', async () => {
    const a = api('C:\\Users\\me\\Desktop\\Solar.moyu');
    expect(await exportTopic(a, { kind: 'share', source: 'Solar.json' })).toEqual({ text: 'Shared: Solar.moyu', ok: true });
    expect(a.pickSavePath).toHaveBeenCalledWith('Solar.moyu');
    expect(a.writeShare.mock.calls[0][0]).toBe('C:\\Users\\me\\Desktop\\Solar.moyu');
  });

  test('cancel writes nothing', async () => {
    const a = api(null);
    expect(await exportTopic(a, { kind: 'share', source: 'Solar.json' })).toBeNull();
    expect(a.writeShare).not.toHaveBeenCalled();
  });

  test('an export error is the message, no dialog', async () => {
    const a = api('x');
    expect(await exportTopic(a, { kind: 'share', source: 'gone.json' })).toEqual({ text: 'gone.json has errors; fix it before sharing.', ok: false });
    expect(a.pickSavePath).not.toHaveBeenCalled();
  });

  test('a failed write is the message', async () => {
    const a = api('C:/x/Solar.moyu');
    a.writeShare.mockRejectedValueOnce('disk full');
    expect(await exportTopic(a, { kind: 'share', source: 'Solar.json' })).toEqual({ text: "Couldn't share: disk full", ok: false });
  });

  test('export carries no profile data: only the folder topic and catalog keys', async () => {
    // exportTopic only reaches the folder files through the api (no DB handle exists here).
    const a = api('C:/x/Solar.moyu');
    await exportTopic(a, { kind: 'share', source: 'Solar.json' });
    const file = JSON.parse(a.writeShare.mock.calls[0][1] as string);
    for (const k of Object.keys(file)) expect(HEADER_KEYS).toContain(k);
    expect(await decodeShare(file)).toEqual({ ok: true, kind: 'topic', topics: [t] });
  });
});
