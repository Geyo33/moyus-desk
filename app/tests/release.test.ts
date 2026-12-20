// What the release workflow relies on: the right tag, the right names, and no update that installed
// apps would refuse. Signs with throwaway keys made by the real Tauri tool.
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { checkTag, installerName, manifest, notesFor, verifyUpdate } from '../tools/release.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);

test('the download has no apostrophe or space: GitHub would change them and break the link', () => {
  expect(installerName('0.2.0')).toBe('MoyusDesk_0.2.0_x64-setup.exe');
});

test('a tag must be v + the version in the files', () => {
  expect(() => checkTag('v0.2.0', '0.2.0')).not.toThrow();
});
test.each([['v0.2.1', '0.2.0'], ['0.2.0', '0.2.0'], ['v0.3.0-beta', '0.3.0-beta'], ['v1.0', '1.0']])('tag %s on version %s is refused', (tag, version) => {
  expect(() => checkTag(tag, version)).toThrow();
});

describe('release notes', () => {
  const log = '# Changelog\n\n## 0.2.1\n\nb\n\n## 0.2.0\n\na\n\n### More\n\nc\n';
  test('are the section of that version', () => {
    expect(notesFor('0.2.1', log)).toBe('b');
    expect(notesFor('0.2.0', log)).toBe('a\n\n### More\n\nc');
  });
  test('work with Windows line ends', () => {
    expect(notesFor('0.2.1', log.replaceAll('\n', '\r\n'))).toBe('b');
  });
  test('a missing or empty section is refused', () => {
    expect(() => notesFor('0.2.2', log)).toThrow();
    expect(() => notesFor('0.2', log)).toThrow();
    expect(() => notesFor('0.3.0', '## 0.3.0\n\n## 0.2.0\n\na\n')).toThrow();
  });
});

test('latest.json points at that version’s installer on GitHub', () => {
  expect(manifest({ version: '0.2.0', sig: 'S', date: '2026-12-20T00:00:00Z' })).toEqual({
    version: '0.2.0',
    pub_date: '2026-12-20T00:00:00Z',
    platforms: {
      'windows-x86_64': {
        signature: 'S',
        url: 'https://github.com/Geyo33/moyus-desk/releases/download/v0.2.0/MoyusDesk_0.2.0_x64-setup.exe',
      },
    },
  });
});

describe('the update signature', () => {
  let dir = '';
  let file: Buffer, sig: string, pubkey: string, otherKey: string;
  const tauri = (...args: string[]) => run(process.execPath, [join(APP, 'node_modules/@tauri-apps/cli/tauri.js'), 'signer', ...args], { cwd: dir });

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'moyus-release-'));
    writeFileSync(join(dir, 'setup.exe'), 'not a real installer');
    await Promise.all([tauri('generate', '--ci', '-p', 'one', '-w', join(dir, 'a.key')), tauri('generate', '--ci', '-p', 'two', '-w', join(dir, 'b.key'))]);
    await tauri('sign', '-f', join(dir, 'a.key'), '-p', 'one', '--app-version', '0.2.0', join(dir, 'setup.exe'));
    file = readFileSync(join(dir, 'setup.exe'));
    sig = readFileSync(join(dir, 'setup.exe.sig'), 'utf8');
    pubkey = readFileSync(join(dir, 'a.key.pub'), 'utf8');
    otherKey = readFileSync(join(dir, 'b.key.pub'), 'utf8');
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('is accepted as made', () => {
    expect(() => verifyUpdate({ file, sig, pubkey, version: '0.2.0' })).not.toThrow();
  });
  test('is refused for a changed file', () => {
    const changed = Buffer.from(file);
    changed[0] ^= 1;
    expect(() => verifyUpdate({ file: changed, sig, pubkey, version: '0.2.0' })).toThrow(/installer/);
  });
  test('is refused when made with another key than the app knows', () => {
    expect(() => verifyUpdate({ file, sig, pubkey: otherKey, version: '0.2.0' })).toThrow(/key/);
  });
  test('is refused for another version', () => {
    expect(() => verifyUpdate({ file, sig, pubkey, version: '0.2.1' })).toThrow(/version/);
  });
  test('is refused when its version was edited afterwards', () => {
    const edited = Buffer.from(Buffer.from(sig, 'base64').toString().replace('version:0.2.0', 'version:0.2.1')).toString('base64');
    expect(() => verifyUpdate({ file, sig: edited, pubkey, version: '0.2.1' })).toThrow(/comment/);
  });
});

describe('release.mjs check-tag', () => {
  const { version } = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'));
  const checkTagCommand = (tag: string) => spawnSync(process.execPath, [join(APP, 'tools/release.mjs'), 'check-tag', tag], { encoding: 'utf8' });
  test('accepts the current version, which has release notes', () => {
    expect(checkTagCommand(`v${version}`)).toMatchObject({ status: 0, stderr: '' });
  });
  test('stops on another version', () => {
    expect(checkTagCommand('v9.9.9').status).toBe(1);
  });
});
