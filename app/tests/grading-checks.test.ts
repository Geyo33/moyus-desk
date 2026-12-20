import { describe, expect, test } from 'vitest';
import { checkReply } from '../src/lib/grading/checks';
import type { GradeItem } from '../src/lib/grading/request';

const items: GradeItem[] = [
  { id: 'o1', kind: 'open', prompt: 'P', reference: 'R', rubric: ['a', 'b'], answer: 'A' },
  { id: 's1', kind: 'short_text', prompt: 'P', accepted: ['x'], answer: 'y' },
];
const r = (id: string, points: unknown[], feedback = 'Good.') => ({ id, notes: 'n', points, feedback });
const reply = (...results: unknown[]) => JSON.stringify({ results });
const good = reply(r('o1', [1, 0.5]), r('s1', [1]));

function ok(text: string) {
  const c = checkReply(text, items);
  if (!c.ok) throw new Error(c.errors.join('; '));
  return c.results;
}
function errors(text: string) {
  const c = checkReply(text, items);
  if (c.ok) throw new Error('expected errors');
  return c.errors;
}

describe('checkReply', () => {
  test('valid reply; notes dropped', () => {
    const res = ok(good);
    expect(res.get('o1')).toEqual({ points: [1, 0.5], feedback: 'Good.' });
    expect(res.get('s1')).toEqual({ points: [1], feedback: 'Good.' });
  });

  test('strips code fences', () => {
    expect(ok('```json\n' + good + '\n```').size).toBe(2);
    expect(ok('```\n' + good + '\n```').size).toBe(2);
  });

  test('takes the outermost object when text surrounds it', () => {
    expect(ok('Here you go: ' + good + ' Thanks!').size).toBe(2);
  });

  test('not JSON → error', () => {
    expect(errors('nope')[0]).toMatch(/JSON/);
    expect(errors('{"results": [')[0]).toMatch(/JSON/);
    expect(errors('[]')[0]).toMatch(/results/);
    expect(errors('{"results": 3}')[0]).toMatch(/results/);
  });

  test('missing, repeated and unknown ids → one error each', () => {
    expect(errors(reply(r('o1', [1, 1])))).toEqual([expect.stringContaining('s1')]);
    const e = errors(reply(r('o1', [1, 1]), r('o1', [1, 1]), r('s1', [1]), r('zz', [1])));
    expect(e).toHaveLength(2);
    expect(e.some((x) => x.includes('o1'))).toBe(true);
    expect(e.some((x) => x.includes('zz'))).toBe(true);
  });

  test('a result that is not an object or has no id → error', () => {
    expect(errors(reply(r('o1', [1, 1]), r('s1', [1]), 'x')).length).toBe(1);
  });

  test('wrong length → error naming the id and the count', () => {
    expect(errors(reply(r('o1', [1]), r('s1', [1])))).toEqual([expect.stringMatching(/o1.*2 credits/)]);
    expect(errors(reply(r('o1', [1, 1]), r('s1', [1, 0])))).toEqual([expect.stringMatching(/s1.*1 credit/)]);
  });

  test('all-zero array of the wrong length → zeros of the right length', () => {
    expect(ok(reply(r('o1', [0, 0, 0]), r('s1', []))).get('o1')!.points).toEqual([0, 0]);
    expect(ok(reply(r('o1', [0, 0, 0]), r('s1', [0, 0]))).get('s1')!.points).toEqual([0]);
  });

  test('values round to 0, 0.5, 1', () => {
    expect(ok(reply(r('o1', [0.7, 0.2]), r('s1', [1]))).get('o1')!.points).toEqual([0.5, 0]);
    expect(ok(reply(r('o1', [1.3, -1]), r('s1', [1]))).get('o1')!.points).toEqual([1, 0]);
    expect(ok(reply(r('o1', ['1', 0]), r('s1', [1]))).get('o1')!.points).toEqual([1, 0]);
    expect(ok(reply(r('o1', [0.75, 0.25]), r('s1', [1]))).get('o1')!.points).toEqual([1, 0.5]);
  });

  test('non-numeric credit or points not an array → error', () => {
    expect(errors(reply(r('o1', ['yes', 1]), r('s1', [1])))).toEqual([expect.stringContaining('o1')]);
    expect(errors(reply({ id: 'o1', notes: '', points: 1, feedback: '' }, r('s1', [1])))).toEqual([expect.stringContaining('o1')]);
  });

  test('empty or missing feedback → null', () => {
    expect(ok(reply(r('o1', [1, 1], '  '), r('s1', [1]))).get('o1')!.feedback).toBeNull();
    expect(ok(reply({ id: 'o1', points: [1, 1] }, r('s1', [1]))).get('o1')!.feedback).toBeNull();
  });

  test('long feedback is cut at a sentence end', () => {
    const fb = 'a'.repeat(379) + '. ' + 'b'.repeat(200);
    expect(ok(reply(r('o1', [1, 1], fb), r('s1', [1]))).get('o1')!.feedback).toBe('a'.repeat(379) + '.');
  });

  test('long feedback with no sentence end → cut at 400 with "…"', () => {
    const fb = 'a'.repeat(500);
    const out = ok(reply(r('o1', [1, 1], fb), r('s1', [1]))).get('o1')!.feedback!;
    expect(out).toBe('a'.repeat(399) + '…');
  });

  test('feedback up to 400 chars is kept as is', () => {
    const fb = 'a'.repeat(400);
    expect(ok(reply(r('o1', [1, 1], fb), r('s1', [1]))).get('o1')!.feedback).toBe(fb);
  });
});
