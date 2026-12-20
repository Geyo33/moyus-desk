// THIRD-PARTY-NOTICES.txt ships in the installer: it must name what ships now.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { npmPackages, packagesHash } from '../tools/notices.mjs';

const text = readFileSync(fileURLToPath(new URL('../src-tauri/THIRD-PARTY-NOTICES.txt', import.meta.url)), 'utf8');

test('the notices match the installed packages', () => {
  expect(/^Packages: (\w+)$/m.exec(text)?.[1], 'packages changed: run `npm run notices`').toBe(packagesHash());
});

test('Moyu’s own license comes first', () => {
  const gpl = text.indexOf('GNU GENERAL PUBLIC LICENSE');
  expect(gpl).toBeGreaterThan(0);
  expect(gpl).toBeLessThan(text.indexOf('THIRD-PARTY SOFTWARE'));
});

test('every npm package that ships is named', () => {
  const pkgs = npmPackages();
  expect(pkgs.map((p) => p.name)).toEqual(expect.arrayContaining(['svelte', 'pixi.js', 'zod', '@sveltejs/kit', '@tauri-apps/api']));
  expect(pkgs.filter((p) => !text.includes(`\n- ${p.name} ${p.version} (`))).toEqual([]);
});

test.each(['\n- tauri 2.', '\n- cssparser 0.', '\n- tauri-plugin-updater 2.', 'SQLite', 'Microsoft WebView2', 'Rust standard library', 'NSIS'])('names %j', (s) => {
  expect(text).toContain(s);
});

test('packages under the MPL say where their source is', () => {
  const mpl = text.match(/^- \S+ \S+ \(MPL-2\.0\).*$/gm) ?? [];
  expect(mpl.length).toBeGreaterThan(0);
  expect(mpl.filter((l) => !/https:\/\/\S+$/.test(l))).toEqual([]);
});

test('no path of the PC it was made on', () => {
  expect(text.match(/\b[A-Z]:\\\S*|\/Users\/\S*|\.cargo\/registry\S*/g)).toBeNull();
});
