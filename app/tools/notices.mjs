// Writes src-tauri/THIRD-PARTY-NOTICES.txt: Moyu's license, then the license texts of everything
// that ships in the installer. Settings opens it ("Licenses").
// Usage: npm run notices                  after any package change (a test fails until then)
//        node tools/notices.mjs --check   exit 1 if the file isn't what this would write now
// A package without a license file stops it: add its text to tools/licenses/ and to MISSING below.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(APP, 'src-tauri', 'THIRD-PARTY-NOTICES.txt');
const LICENSES = path.join(APP, 'tools', 'licenses');
const TARGET = 'x86_64-pc-windows-msvc';

/** Dev packages whose code ends up in the page bundle (seen in the source maps of a build). */
const SHIPPED_DEV = ['@sveltejs/kit', 'clsx', 'svelte'];
/** Packages with types only: nothing of them ships. */
const TYPES_ONLY = /^@types\/|^@webgpu\/types$/;

/** Rust packages published without their license file, and where its text is here. @type {Record<string, string>} */
const MISSING = {
  'alloc-stdlib': 'alloc-no-stdlib.txt',
  'clipboard-win': 'clipboard-win.txt',
  selectors: 'MPL-2.0.txt',
  'webview2-com': 'webview2-rs.txt',
  'webview2-com-macros': 'webview2-rs.txt',
  'webview2-com-sys': 'webview2-rs.txt',
};

/** @typedef {{ name: string, version: string, license: string, source: string, texts: string[] }} Entry */

/** Shipped code that is no package of its own. @type {{ line: string, file?: string }[]} */
const OTHERS = [
  { line: 'Rust standard library (MIT OR Apache-2.0) https://github.com/rust-lang/rust', file: 'rust.txt' },
  { line: 'Microsoft WebView2 SDK loader (BSD-3-Clause) https://www.nuget.org/packages/Microsoft.Web.WebView2', file: 'webview2-sdk.txt' },
  { line: 'NSIS, the installer (zlib/libpng and others) https://nsis.sourceforge.io', file: 'nsis.txt' },
  { line: 'nsis-tauri-utils, installer plugin (MIT OR Apache-2.0) https://github.com/tauri-apps/nsis-tauri-utils', file: 'nsis-tauri-utils.txt' },
  { line: 'SQLite (public domain) https://sqlite.org/copyright.html' },
];

const read = (/** @type {string} */ f) => readFileSync(f, 'utf8');
const byName = (/** @type {{ name: string, version: string }} */ a, /** @type {{ name: string, version: string }} */ b) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0;

/** The npm packages that ship, from package-lock.json. @returns {{ name: string, version: string, license: string, dir: string }[]} */
export function npmPackages() {
  const lock = JSON.parse(read(path.join(APP, 'package-lock.json'))).packages;
  return Object.entries(lock)
    .filter(([dir]) => dir !== '')
    .map(([dir, p]) => ({ name: dir.replace(/^.*node_modules\//, ''), version: p.version, license: p.license ?? '', dir, dev: !!p.dev }))
    .filter((p) => (!p.dev || (SHIPPED_DEV.includes(p.name) && p.dir === `node_modules/${p.name}`)) && !TYPES_ONLY.test(p.name))
    .map(({ name, version, license, dir }) => ({ name, version, license, dir }))
    .sort(byName);
}

/** Changes when a package is added, removed or updated; not with Moyu's own version. */
export function packagesHash() {
  const rust = [...read(path.join(APP, 'src-tauri', 'Cargo.lock')).matchAll(/^name = "([^"]+)"\r?\nversion = "([^"]+)"/gm)]
    .filter(([, name]) => name !== 'moyus-desk')
    .map(([, name, version]) => `${name} ${version}`);
  const npm = npmPackages().map((p) => `${p.name} ${p.version}`);
  return createHash('sha256').update([...rust.sort(), ...npm].join('\n')).digest('hex').slice(0, 16);
}

/** The license files in a package's folder (and in a LICENSES folder). @param {string} dir @returns {string[]} */
function licenseTexts(dir) {
  return readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f))
    .sort()
    .flatMap((f) => {
      const full = path.join(dir, f);
      if (!statSync(full).isDirectory()) return /\.(rs|js|ts|json)$/i.test(f) ? [] : [read(full)];
      return readdirSync(full).sort().map((g) => read(path.join(full, g)));
    });
}

/** Everything the Windows app links, from cargo's resolved graph (no build or dev dependencies). @returns {Entry[]} */
function rustEntries() {
  const meta = JSON.parse(
    execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', TARGET], {
      cwd: path.join(APP, 'src-tauri'),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  const nodes = new Map(meta.resolve.nodes.map((/** @type {any} */ n) => [n.id, n]));
  /** @type {Set<string>} */
  const used = new Set();
  const todo = [meta.resolve.root];
  for (let id = todo.pop(); id; id = todo.pop()) {
    if (used.has(id)) continue;
    used.add(id);
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((/** @type {any} */ k) => k.kind === null)) todo.push(d.pkg);
  }
  return meta.packages
    .filter((/** @type {any} */ p) => used.has(p.id) && p.id !== meta.resolve.root)
    .map((/** @type {any} */ p) => {
      const texts = licenseTexts(path.dirname(p.manifest_path));
      if (!texts.length && MISSING[p.name]) texts.push(read(path.join(LICENSES, MISSING[p.name])));
      return { name: p.name, version: p.version, license: p.license ?? 'see text', source: `https://crates.io/crates/${p.name}/${p.version}`, texts };
    });
}

/** @returns {Entry[]} */
function npmEntries() {
  return npmPackages().map((p) => ({
    name: p.name,
    version: p.version,
    license: p.license,
    source: `https://www.npmjs.com/package/${p.name}/v/${p.version}`,
    texts: licenseTexts(path.join(APP, p.dir)),
  }));
}

const RULE = '='.repeat(80);

/** The whole file. */
export function notices() {
  const entries = [...rustEntries(), ...npmEntries()].sort(byName);
  const bare = entries.filter((e) => !e.texts.length).map((e) => `${e.name} ${e.version} (${e.license})`);
  if (bare.length) throw new Error(`no license file in: ${bare.join(', ')}`);

  // One text, many packages: printed once, under everyone who uses it.
  /** @type {Map<string, { text: string, users: string[] }>} */
  const texts = new Map();
  const add = (/** @type {string} */ text, /** @type {string} */ user) => {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    const key = clean.replace(/\s+/g, ' ');
    const t = texts.get(key) ?? { text: clean, users: [] };
    if (!t.users.includes(user)) t.users.push(user);
    texts.set(key, t);
  };
  for (const e of entries) for (const t of e.texts) add(t, `${e.name} ${e.version}`);
  for (const o of OTHERS) if (o.file) add(read(path.join(LICENSES, o.file)), o.line.replace(/ \(.*$/, ''));

  const gpl = read(path.join(APP, '..', 'LICENSE')).replace(/\r\n?/g, '\n').trim();
  return [
    "Moyu's Desk: licenses",
    `Packages: ${packagesHash()}`,
    '',
    "Moyu's Desk is free software under the GNU General Public License, version 3.",
    'Source code: https://github.com/Geyo33/moyus-desk',
    'It is built with the software listed below. Thank you to everyone who made it.',
    '',
    RULE,
    "MOYU'S DESK",
    RULE,
    '',
    gpl,
    '',
    RULE,
    'THIRD-PARTY SOFTWARE',
    RULE,
    '',
    ...OTHERS.map((o) => `- ${o.line}`),
    ...entries.map((e) => `- ${e.name} ${e.version} (${e.license}) ${e.source}`),
    '',
    ...[...texts.values()].flatMap((t) => [RULE, `Used by: ${t.users.join(', ')}`, RULE, '', t.text, '']),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = notices();
  if (process.argv.includes('--check')) {
    const now = existsSync(OUT) ? read(OUT).replace(/\r\n/g, '\n') : '';
    if (now !== text) {
      console.error('THIRD-PARTY-NOTICES.txt is out of date: run `npm run notices`');
      process.exit(1);
    }
    console.log('notices: ok');
  } else {
    writeFileSync(OUT, text);
    console.log(`notices: ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
  }
}
