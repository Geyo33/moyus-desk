import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { capsOf, loadPresets, parsePresets } from '../src/lib/providers/presets';

const file = JSON.parse(readFileSync('static/providers/presets.json', 'utf8'));
const presets = parsePresets(file);
const byId = (id: string) => presets.find((p) => p.id === id)!;

describe('shipped presets file', () => {
  test('parses, ids unique, in design order, custom last', () => {
    expect(presets.map((p) => p.id)).toEqual([
      'openai',
      'anthropic',
      'gemini',
      'deepseek',
      'openrouter',
      'groq',
      'mistral',
      'kimi',
      'qwen',
      'custom',
    ]);
  });

  test('every preset but custom has an https base URL and a key page; model docs are https', () => {
    for (const p of presets.filter((p) => p.id !== 'custom')) {
      expect(p.baseUrl, p.id).toMatch(/^https:\/\/[^/?#]+(\/[^?#]*)?$/);
      expect(p.baseUrl!.endsWith('/'), p.id).toBe(false);
      expect(p.keyUrl, p.id).toMatch(/^https:\/\//);
      if (p.modelsUrl) expect(p.modelsUrl, p.id).toMatch(/^https:\/\//);
    }
  });

  test('no preset has a default model', () => {
    for (const p of presets) expect(p, p.id).not.toHaveProperty('defaultModel');
    expect(file.presets.some((p: object) => 'defaultModel' in p)).toBe(false);
  });

  test('custom has no base URL and no model docs', () => {
    expect(byId('custom')).toMatchObject({ baseUrl: null, json: 'none' });
    expect(byId('custom').modelsUrl).toBeUndefined();
  });

  test('anthropic: strict schema, no temperature', () => {
    expect(byId('anthropic')).toMatchObject({ json: 'schema', temperature: false });
  });

  test('gemini has a data notice', () => {
    expect(byId('gemini').dataNotice).toMatch(/\w/);
  });
});

describe('parsePresets', () => {
  const ok = { id: 'x', name: 'X', baseUrl: 'https://x.com/v1', json: 'object', temperature: true, models: true };
  const wrap = (presets: unknown[]) => ({ format: 'moyus-desk/presets', version: 1, presets });

  test('bad file throws', () => {
    expect(() => parsePresets({ format: 'x' })).toThrow();
    expect(() => parsePresets(wrap([{ ...ok, json: 'maybe' }]))).toThrow();
    expect(() => parsePresets(wrap([{ ...ok, id: 'Bad Id' }]))).toThrow();
    expect(() => parsePresets(wrap([{ ...ok, baseUrl: 'http://x.com/v1' }]))).toThrow();
    expect(() => parsePresets(wrap([ok, ok]))).toThrow(/duplicate/i);
    expect(() => parsePresets(wrap([{ ...ok, modelsUrl: 'http://x.com' }]))).toThrow();
  });

  test('an older entry with defaultModel still parses, without it', () => {
    const [p] = parsePresets(wrap([{ ...ok, defaultModel: 'm' }]));
    expect(p).not.toHaveProperty('defaultModel');
  });

  test('capsOf', () => {
    expect(capsOf(parsePresets(wrap([ok]))[0])).toEqual({ json: 'object', temperature: true, models: true });
  });
});

test('loadPresets fetches /providers/presets.json', async () => {
  const fetchFn = vi.fn(async () => new Response(JSON.stringify(file)));
  expect((await loadPresets(fetchFn)).length).toBe(10);
  expect(fetchFn).toHaveBeenCalledWith('/providers/presets.json');
});
