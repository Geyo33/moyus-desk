import { describe, expect, test } from 'vitest';
import { parseTopicText } from '../src/lib/topics/parse';

describe('parseTopicText', () => {
  test('strips a UTF-8 BOM', () => {
    expect(parseTopicText('﻿{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });
  test('takes the fenced json block out of a chat reply', () => {
    expect(parseTopicText('Plan...\n```json\n{"a":1}\n```\nbye')).toEqual({ ok: true, value: { a: 1 } });
  });
  test('takes a plain fenced block too', () => {
    expect(parseTopicText('x\n```\n{"a":2}\n```')).toEqual({ ok: true, value: { a: 2 } });
  });
  test('reports a syntax error', () => {
    const r = parseTopicText('{"a":');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^Not valid JSON/);
  });
});
