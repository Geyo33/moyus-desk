// Safety rules for the GitHub workflows: no code that can change behind our back, no secrets within
// reach of a pull request or of the build.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const DIR = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const FILES = ['checks.yml', 'release.yml'];
const read = (f: string) => readFileSync(DIR + f, 'utf8').replaceAll('\r\n', '\n');

/** Blocks that start at an indent: the jobs (2 spaces) or the steps (`      - `), by name. */
const jobs = (f: string) => Object.fromEntries(
  read(f).split(/^jobs:\n/m)[1].split(/^ {2}(?=[\w-]+:\n)/m).slice(1).map((b) => [b.split(':', 1)[0], b]),
);
const steps = (text: string) => text.split(/^ {6}- /m).slice(1);

test('these are all the workflows', () => {
  expect(readdirSync(DIR).sort()).toEqual(FILES);
});

test.each(FILES)('%s: every action is pinned to a commit', (f) => {
  const uses = [...read(f).matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  expect(uses.length).toBeGreaterThan(0);
  // Our own checks are part of the same commit.
  const others = uses.filter((u) => u !== './.github/workflows/checks.yml');
  expect(others.filter((u) => !/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/.test(u))).toEqual([]);
});

test.each(FILES)('%s: no rights unless a job asks, and never for pull requests from outside', (f) => {
  expect(read(f)).toMatch(/^permissions: \{\}$/m);
  expect(read(f)).not.toContain('pull_request_target');
  // Checkout leaves the job's token on disk by default, where a build script could read it.
  expect(read(f).split('actions/checkout@').length).toBe(read(f).split('persist-credentials: false').length);
});

test.each(FILES)('%s: values from GitHub reach commands through env, never inside them', (f) => {
  const commands = steps(read(f)).filter((s) => /^\s*(- )?run:/m.test(s)).map((s) => s.slice(s.indexOf('run:')));
  expect(commands.length).toBeGreaterThan(0);
  expect(commands.filter((c) => c.includes('${{'))).toEqual([]);
});

test('the checks can read the code and nothing else', () => {
  expect(read('checks.yml')).not.toMatch(/secrets\.|write/);
});

test('only the signing step sees the update key', () => {
  const withSecrets = steps(read('release.yml')).filter((s) => s.includes('secrets.'));
  expect(withSecrets.map((s) => s.split('\n', 1)[0])).toEqual(['name: Sign the update']);
  expect(jobs('release.yml').draft).toContain('name: Sign the update');
});

test('the job that builds can’t write, and the job that writes runs no install scripts', () => {
  const { build, draft } = jobs('release.yml');
  expect(build).not.toContain('write');
  expect(draft).toContain('contents: write');
  expect(draft).toContain('npm ci --ignore-scripts');
  expect(draft).not.toMatch(/npm ci(?! --ignore-scripts)/);
});

test('a release is a draft of an existing tag, and never replaces files', () => {
  const { draft } = jobs('release.yml');
  expect(draft).toContain('--draft');
  expect(draft).toContain('--verify-tag');
  expect(draft).not.toContain('--clobber');
});

test('a tag that already has a release or a draft stops before signing (gh makes a second draft without asking)', () => {
  const { draft } = jobs('release.yml');
  const look = draft.indexOf('gh release list');
  expect(look).toBeGreaterThan(0);
  expect(look).toBeLessThan(draft.indexOf('name: Sign the update'));
  expect(read('release.yml')).toMatch(/^concurrency:\n {2}group: release-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false$/m);
});

test('an installer nobody has tried doesn’t stay downloadable', () => {
  expect(jobs('release.yml').build).toContain('retention-days: 1');
});

test('only this repo can make releases, not a fork', () => {
  for (const job of Object.values(jobs('release.yml'))) expect(job).toContain("if: github.repository == 'Geyo33/moyus-desk'");
});
