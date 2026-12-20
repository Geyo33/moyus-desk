// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { appFrames, errorKind, installCrashLog } from '../src/lib/crashlog';

const ORIGIN = 'http://tauri.localhost';

describe('appFrames', () => {
  test('keeps only frames from the app bundle, origin stripped', () => {
    const stack = [
      'TypeError: secret topic text',
      '    at f (http://tauri.localhost/_app/immutable/chunks/B3x.js:1:4567)',
      '    at http://localhost:1420/@fs/E:/Users/x/a.ts:3:4',
      '    at g (https://cdn.example/x.js:1:1)',
      '    at h (http://tauri.localhost/node_modules/.vite/deps/y.js:9:9)',
      '    at http://tauri.localhost/@fs/E:/Users/bob/z.ts?v=1:2:3',
    ].join('\n');
    expect(appFrames(stack, ORIGIN)).toEqual(['_app/immutable/chunks/B3x.js:1:4567']);
  });

  test('drops the query and keeps at most 5 frames', () => {
    const stack = Array.from({ length: 9 }, (_, i) => `    at f${i} (http://tauri.localhost/src/a${i}.ts?t=123:${i + 1}:2)`).join('\n');
    const out = appFrames(stack, ORIGIN);
    expect(out).toHaveLength(5);
    expect(out[0]).toBe('src/a0.ts:1:2');
  });

  test('no stack: no frames', () => {
    expect(appFrames(undefined, ORIGIN)).toEqual([]);
  });
});

describe('errorKind', () => {
  test('an Error gives its constructor name, never the message', () => {
    expect(errorKind(new TypeError('secret topic text'))).toBe('TypeError');
  });
  test('a non-Error reason is a rejection', () => {
    expect(errorKind('x')).toBe('rejection');
    expect(errorKind(undefined)).toBe('rejection');
  });
  test('an odd constructor name falls back to Error', () => {
    class Weird extends Error {}
    Object.defineProperty(Weird, 'name', { value: 'C:\\Users\\bob' });
    expect(errorKind(new Weird('x'))).toBe('Error');
  });
});

describe('installCrashLog', () => {
  test('an uncaught error is sent once, with nothing from its message', () => {
    const send = vi.fn();
    installCrashLog(send, window);
    const err = new RangeError('C:\\Users\\bob');
    window.dispatchEvent(new ErrorEvent('error', { error: err, message: 'C:\\Users\\bob' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('RangeError');
    expect(JSON.stringify(send.mock.calls)).not.toContain('bob');
  });

  test('an unhandled rejection is sent', () => {
    const send = vi.fn();
    const target = new EventTarget() as unknown as Window;
    installCrashLog(send, target);
    const e = new Event('unhandledrejection') as Event & { reason?: unknown };
    e.reason = 'some text';
    target.dispatchEvent(e);
    expect(send).toHaveBeenCalledWith('rejection', []);
  });
});
