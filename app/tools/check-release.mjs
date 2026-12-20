// Static checks on a release build, run after `npm run tauri build` (every release).
// Fails on: the dev sample topic in build/, a CSP that allows the dev server or unsafe-eval, source maps in build/,
// bundle targets other than NSIS alone, updater settings that are missing or unsafe, license notices
// that are out of date.
// Usage: node tools/check-release.mjs   → "release check: ok" (exit 0), or each problem (exit 1).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const BUILD = path.join(APP, 'build');
const CONF = path.join(APP, 'src-tauri', 'tauri.conf.json');

// The dev sample's own text (title and topic id). Its source name `builtin:dev-quick-check` is
// expected: release builds list it in DEV_ONLY_SOURCES to hide the row a dev build left behind.
const DEV_STRINGS = ['Dev quick check', 'd4499ed3-2964-47f8-b77d-fb43caf97dbb'];
// The dev server (ws://localhost:1420); http://ipc.localhost is Tauri's IPC origin on Windows and stays.
const CSP_BANNED = [['//localhost', /\/\/localhost\b/], ['unsafe-eval', /unsafe-eval/]];

const UPDATES_AT = 'https://github.com/Geyo33/moyus-desk/releases/latest/download/latest.json';

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const problems = [];

if (!fs.existsSync(BUILD)) {
  problems.push(`no build folder at ${BUILD}: run the release build first`);
} else {
  for (const file of walk(BUILD)) {
    const rel = path.relative(APP, file).replaceAll('\\', '/');
    if (file.endsWith('.map')) problems.push(`source map shipped: ${rel}`);
    const text = fs.readFileSync(file, 'latin1');
    for (const s of DEV_STRINGS) if (text.includes(s)) problems.push(`dev string "${s}" in ${rel}`);
  }
}

const conf = JSON.parse(fs.readFileSync(CONF, 'utf8'));
const targets = conf.bundle?.targets;
if (!Array.isArray(targets) || targets.length !== 1 || targets[0] !== 'nsis') {
  problems.push('bundle.targets must be ["nsis"] (releases ship the NSIS installer only)');
}

const csp = conf.app?.security?.csp;
if (typeof csp !== 'string' || csp === '') problems.push('app.security.csp is missing');
else for (const [name, re] of CSP_BANNED) if (re.test(csp)) problems.push(`app.security.csp contains "${name}"`);

const updater = conf.plugins?.updater ?? {};
if (!updater.pubkey) problems.push('plugins.updater.pubkey is empty: this app could never update itself');
if (JSON.stringify(updater.endpoints) !== JSON.stringify([UPDATES_AT])) problems.push(`plugins.updater.endpoints must be only ${UPDATES_AT}`);
if (updater.requireSignedVersion !== true) problems.push('plugins.updater.requireSignedVersion must be true');
for (const key of Object.keys(updater)) if (key.startsWith('dangerous')) problems.push(`plugins.updater.${key} must not be set`);

const notices = spawnSync(process.execPath, [path.join(APP, 'tools', 'notices.mjs'), '--check'], { encoding: 'utf8' });
if (notices.status !== 0) problems.push(notices.stderr.trim().split('\n').at(-1) || 'the license notices could not be checked');

if (problems.length) {
  console.error('release check: failed');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('release check: ok');
