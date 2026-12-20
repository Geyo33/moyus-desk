// The documents people read on the repo page: links and pictures work, and no private file is named.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { INSIDER, PRIVATE } from './helpers/privatePaths';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DOCS = ['README.md', 'CHANGELOG.md', 'docs/making-topics.md', 'docs/core-spec.md', 'docs/app-shell.md',
  'docs/game-design-spec.md', 'docs/grading-prompt.md', 'docs/topic-creation-prompt.md'];

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

function linesMatching(file: string, re: RegExp): string[] {
  return read(file).split('\n').flatMap((l, i) => (re.test(l) ? [`${file}:${i + 1}: ${l.trim()}`] : []));
}

/** Whether a path from the repo root exists with exactly this spelling: Windows ignores case, GitHub doesn't. */
function existsExactly(path: string): boolean {
  let dir = ROOT;
  for (const name of path.split(/[\\/]/).filter(Boolean)) {
    if (name !== '..' && (!existsSync(dir) || !readdirSync(dir).includes(name))) return false;
    dir = join(dir, name);
  }
  return true;
}

/** GitHub's anchors for a page's headings. */
const anchors = (file: string) =>
  [...read(file).matchAll(/^#+ (.+)$/gm)].map((m) => m[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-'));

/** Links to a heading that isn't there, on the same page or another document. */
function brokenAnchors(file: string): string[] {
  return [...read(file).matchAll(/\]\(([^)\s:#]*)#([^)\s]+)\)/g)]
    .filter(([, page]) => !page || page.endsWith('.md'))
    .filter(([, page, id]) => !anchors(page ? join(dirname(file), page) : file).includes(id))
    .map(([, page, id]) => `${page}#${id}`);
}

function brokenLinks(file: string): string[] {
  const targets = [...read(file).matchAll(/\]\(([^)\s]+)[^)]*\)|src="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  return targets
    .filter((t) => !/^https?:/.test(t) && !t.startsWith('#'))
    .filter((t) => !existsExactly(join(dirname(file), decodeURI(t.replace(/#.*$/, '')))));
}

test.each(DOCS)('%s names no private file', (f) => {
  expect(linesMatching(f, PRIVATE)).toEqual([]);
});
test.each(DOCS)('%s speaks to strangers', (f) => {
  expect(linesMatching(f, INSIDER)).toEqual([]);
});
test.each(DOCS)('%s: every relative link and picture exists, same case', (f) => {
  expect(brokenLinks(f)).toEqual([]);
});
test.each(DOCS)('%s: every link to a heading finds it', (f) => {
  expect(brokenAnchors(f)).toEqual([]);
});

// Every app label is bold in the guide, and bold is used for nothing else. The number is how often
// the app shows the label, so renaming one of two buttons fails too. A new place: raise the number.
const LABELS: Record<string, number> = {
  'Create topic…': 1, 'Import topic…': 1, Subject: 1, Level: 1, 'Explain in': 1, 'Language to learn': 1,
  "I'll add my own files": 1, 'AI chat to use': 1, 'Other…': 1, 'More options': 1, 'Exercises before the exam': 1,
  'Pass score (%)': 1, 'Include written answers (graded by AI)': 1, 'Go to import': 2, 'Paste from clipboard': 3,
  'Open file…': 3, 'Copy fix request': 4, 'Paste new answer': 1, 'Save to library': 2, 'Study this': 1, Continue: 2,
  'Fix…': 1, 'Back to series': 1, 'Preview series': 1, 'Save series to library': 2, 'Study part 1': 1,
};
const guide = read('docs/making-topics.md');
/** The app's own text: no comments, and no numbered steps (they quote the buttons). */
const appSource = ['companion/CompanionMenu', 'panel/CreateView', 'panel/ImportView', 'panel/SeriesCollect']
  .map((f) => read(`app/src/lib/${f}.svelte`))
  .join('\n')
  .replace(/^\s*(\/\/|\/?\*).*$/gm, '')
  .replace(/<ol[\s\S]*?<\/ol>/g, '');
/** The label as a whole text: between tags, or a quoted string. */
const shown = (label: string) => {
  const text = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...appSource.matchAll(new RegExp(`[>'}]\\s*${text}(?=\\s*(<|'|\\())`, 'g'))].length;
};
const boldTexts = (md: string) => [...md.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]);

test.each(Object.entries(LABELS))('the guide\'s label "%s" is in the guide and in the app', (label, times) => {
  expect(guide).toContain(`**${label}**`);
  expect(shown(label)).toBe(times);
});
test('every bold label in the guide is checked', () => {
  expect(boldTexts(guide).filter((b) => !(b in LABELS))).toEqual([]);
});
test('the copy button keeps its name (the chat at the end changes)', () => {
  expect(guide).toContain('"Copy instructions & open Claude"');
  expect(appSource).toContain('>Copy instructions &amp; open {name}<');
});
