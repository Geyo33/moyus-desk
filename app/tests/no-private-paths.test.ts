// Code and tests must not point at files that stay out of the public repo (design notes, plans,
// old folders, private artifact links). Public specs (core-spec, game-design-spec, app-shell, the
// two prompt docs) are fine.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';
import { INSIDER_CODE, PRIVATE } from './helpers/privatePaths';

const APP = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', 'target', '.svelte-kit', 'build', 'gen', 'fixtures', 'no-private-paths.test.ts', 'privatePaths.ts']);
const SKIP_DIRS = [join('static', 'sprites'), 'art'];
const EXT = /\.(ts|js|mjs|cjs|svelte|rs|txt|json|sql|toml|html|css)$/;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (SKIP.has(e.name) || SKIP_DIRS.includes(relative(APP, p))) return [];
    return e.isDirectory() ? files(p) : EXT.test(e.name) ? [p] : [];
  });
}

const linesMatching = (paths: string[], re: RegExp) =>
  paths.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .flatMap((line, i) => (re.test(line) ? [`${relative(APP, f)}:${i + 1}: ${line.trim()}`] : [])),
  );

test('no app file names a private doc or folder', () => {
  expect(linesMatching(files(APP), PRIVATE)).toEqual([]);
});

// Not the migrations: installed apps compare their checksums, so even their comments can't change.
test('no app file speaks in milestones or private ids', () => {
  const paths = files(APP).filter((f) => !f.includes('migrations'));
  expect(linesMatching(paths, INSIDER_CODE)).toEqual([]);
});
