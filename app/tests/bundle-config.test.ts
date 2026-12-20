// Release bundle settings that the bundler does not check itself.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const conf = JSON.parse(readFileSync(fileURLToPath(new URL('../src-tauri/tauri.conf.json', import.meta.url)), 'utf8'));

test('productName has no straight apostrophe (Tauri NSIS template quotes paths with it; makensis aborts)', () => {
  expect(conf.productName).not.toContain("'");
  expect(conf.productName).toBe('Moyu’s Desk');
});

test('the installer and uninstaller carry the app icon (NSIS uses its own without these)', () => {
  expect(conf.bundle.windows?.nsis?.installerIcon).toBe('icons/icon.ico');
  expect(conf.bundle.windows?.nsis?.uninstallerIcon).toBe('icons/icon.ico');
});

test('only the NSIS installer is built (no MSI)', () => {
  expect(conf.bundle.targets).toEqual(['nsis']);
});

test('installs per user, no admin', () => {
  expect(conf.bundle.windows?.nsis?.installMode).toBe('currentUser');
});

test('WebView2 bootstrapper is embedded (no extra download step on machines without it)', () => {
  expect(conf.bundle.windows?.webviewInstallMode).toEqual({ type: 'embedBootstrapper', silent: true });
});

test('versions match in tauri.conf.json, package.json, Cargo.toml and both lock files', () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  const cargo = readFileSync(fileURLToPath(new URL('../src-tauri/Cargo.toml', import.meta.url)), 'utf8');
  const cargoVersion = /\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
  expect(pkg.version).toBe(conf.version);
  expect(cargoVersion).toBe(conf.version);
  const lock = JSON.parse(readFileSync(fileURLToPath(new URL('../package-lock.json', import.meta.url)), 'utf8'));
  expect([lock.version, lock.packages[''].version]).toEqual([conf.version, conf.version]);
  const cargoLock = readFileSync(fileURLToPath(new URL('../src-tauri/Cargo.lock', import.meta.url)), 'utf8');
  expect(/name = "moyus-desk"\r?\nversion = "([^"]+)"/.exec(cargoLock)?.[1]).toBe(conf.version);
});

test('updates come from the public releases page only, signed, with the version bound to the signature', () => {
  const u = conf.plugins?.updater;
  expect(u?.endpoints).toEqual(['https://github.com/Geyo33/moyus-desk/releases/latest/download/latest.json']);
  expect(u.requireSignedVersion).toBe(true);
  expect(u.windows).toEqual({ installMode: 'passive' });
  // A minisign public key: a comment line, then 42 bytes starting with "Ed".
  const key = Buffer.from(Buffer.from(u.pubkey, 'base64').toString().split('\n')[1] ?? '', 'base64');
  expect([key.length, key.subarray(0, 2).toString()]).toEqual([42, 'Ed']);
  expect(Object.keys(u).filter((k) => k.startsWith('dangerous'))).toEqual([]);
});

test('local builds need no update key (signing is its own release step)', () => {
  expect(conf.bundle.createUpdaterArtifacts).toBeUndefined();
});

test('the license notices ship with the app', () => {
  expect(conf.bundle.resources).toEqual({ 'THIRD-PARTY-NOTICES.txt': 'THIRD-PARTY-NOTICES.txt' });
});
