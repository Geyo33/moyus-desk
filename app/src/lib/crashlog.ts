// Crash log, frontend side: uncaught errors and unhandled rejections go to Rust's `log_crash` as an
// error kind and code locations only. Messages are never read: they can hold topic text, answers or
// Windows paths with the user's name.

const MAX_FRAMES = 5;
const KIND = /^[A-Za-z0-9_]{1,40}$/;
/** `url:line:col` at the end of a stack line, with or without the `(…)` around it. */
const FRAME = /(\S+?):(\d+):(\d+)\)?\s*$/;

/** Stack locations inside the app's own bundle, origin stripped, at most 5. */
export function appFrames(stack: string | undefined, origin: string): string[] {
  if (!stack) return [];
  const out: string[] = [];
  for (const line of stack.split('\n')) {
    const m = FRAME.exec(line);
    if (!m) continue;
    let url = m[1].replace(/^\(/, '');
    if (!url.startsWith(origin + '/')) continue;
    url = url.slice(origin.length + 1).replace(/\?.*$/, '');
    if (url.includes('@fs') || url.includes('node_modules')) continue;
    out.push(`${url}:${m[2]}:${m[3]}`);
    if (out.length === MAX_FRAMES) break;
  }
  return out;
}

/** The error's constructor name (TypeError…), or 'rejection' for a non-Error reason. */
export function errorKind(reason: unknown): string {
  if (!(reason instanceof Error)) return 'rejection';
  const name = reason.constructor?.name;
  return typeof name === 'string' && KIND.test(name) ? name : 'Error';
}

/** Sends every uncaught error and unhandled rejection of this window to `send`. */
export function installCrashLog(send: (kind: string, frames: string[]) => void, target: Window = window): void {
  const origin = target.location?.origin ?? '';
  const report = (reason: unknown) => {
    try {
      send(errorKind(reason), reason instanceof Error ? appFrames(reason.stack, origin) : []);
    } catch {
      // the log must never throw on its own
    }
  };
  target.addEventListener('error', (e) => report((e as ErrorEvent).error));
  target.addEventListener('unhandledrejection', (e) => report((e as PromiseRejectionEvent).reason));
}
