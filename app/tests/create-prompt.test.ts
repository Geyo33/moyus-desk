import { describe, expect, test } from 'vitest';
import {
  buildCreationPrompt,
  CREATION_PROMPT,
  DEFAULT_FORM,
  formReady,
  siteName,
  siteUrl,
  type CreateForm,
} from '../src/lib/topics/createPrompt';
import { ExerciseSchema } from '../src/lib/topics/schema';

const form = (o: Partial<CreateForm> = {}): CreateForm => ({ ...DEFAULT_FORM, subject: 'French conditional', level: 'B1', ...o });
const nl = (s: string) => s.replace(/\r\n/g, '\n');

describe('creation prompt text', () => {
  test('prompt carries the app name only', () => {
    expect(CREATION_PROMPT).toContain("Moyu's Desk");
    expect(CREATION_PROMPT).not.toContain('Desktop Student');
  });

  test('the rules added in v2.1', () => {
    const t = nl(CREATION_PROMPT);
    expect(t).toContain('- If material is attached, a variant may use a new example, but its answer must follow from what the material teaches');
    expect(t).toContain('You may use facts from figures and tables, but describe them in words');
    expect(t).toContain('true_false: one claim per statement');
    expect(t).toContain('Ask only for numbers worth remembering');
    expect(t).toContain('Say "next" for part N.');
    expect(t).toContain('Say "next" for the rest of this part.');
  });

  test("prompt lists exactly the schema's types and their answer-key fields", () => {
    const text = nl(CREATION_PROMPT);
    const start = text.indexOf('Types and their answer keys:\n') + 'Types and their answer keys:\n'.length;
    const block = text.slice(start, text.indexOf('\n\n', start));
    const listed = new Map<string, Set<string>>();
    for (const line of block.split('\n')) {
      const t = /^ {2}(\w+)\s/.exec(line);
      if (!t) continue;
      // Keys directly inside "answer": { … } (not the rubric's own keys).
      const answer = line.slice(line.indexOf('"answer"'));
      const fields = new Set<string>();
      let depth = 0;
      for (let i = 0; i < answer.length; i++) {
        const c = answer[i];
        if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') depth--;
        else if (c === '"' && depth === 1) {
          const k = /^"(\w+)":/.exec(answer.slice(i));
          if (k) fields.add(k[1]);
          i = answer.indexOf('"', i + 1);
        }
      }
      listed.set(t[1], fields);
    }
    const schema = new Map(
      ExerciseSchema.options.map((o) => [o.shape.type.value as string, new Set(Object.keys(o.shape.answer.shape))]),
    );
    expect([...listed.keys()].sort()).toEqual([...schema.keys()].sort());
    for (const [type, fields] of schema) expect([...listed.get(type)!].sort(), type).toEqual([...fields].sort());
  });
});

describe('buildCreationPrompt', () => {
  test('fills every placeholder', () => {
    const p = buildCreationPrompt(form());
    expect(p).not.toContain('{{');
    expect(p).toContain('Subject: French conditional');
    expect(p).toContain('Level: B1');
    expect(p).toContain('Language for prompts, lessons and explanations: English');
    expect(p).toContain('Target language (language-learning topics only, otherwise "none"): none');
    expect(p).toContain('Exercises per topic file: 20');
    expect(p).toContain('Pass score: 0.7');
    expect(p).toContain('Open-answer exercises allowed: no');
    expect(p).toContain('Material attached: no, use your own knowledge of the subject');
    expect(p).toContain('"passScore": 0.7');
  });

  test('material yes and open yes', () => {
    const p = buildCreationPrompt(form({ material: true, openAllowed: true, passPercent: 85, targetLanguage: 'French' }));
    expect(p).toContain('Material attached: yes');
    expect(p).toContain('Open-answer exercises allowed: yes');
    expect(p).toContain('Pass score: 0.85');
    expect(p).toContain('otherwise "none"): French');
  });

  test('user text is inserted once, verbatim, on one line', () => {
    const p = buildCreationPrompt(form({ subject: 'a {{LEVEL}}\nb', level: ' C1 ' }));
    expect(p).toContain('Subject: a {{LEVEL}} b\n');
    expect(p).toContain('Level: C1\n');
  });
});

describe('chat site', () => {
  test('siteUrl', () => {
    expect(siteUrl(form())).toBe('https://claude.ai/new');
    expect(siteUrl(form({ site: 'chatgpt' }))).toBe('https://chatgpt.com/');
    expect(siteUrl(form({ site: 'gemini' }))).toBe('https://gemini.google.com/app');
    expect(siteUrl(form({ site: 'mistral' }))).toBe('https://chat.mistral.ai/chat');
    expect(siteUrl(form({ site: 'deepseek' }))).toBe('https://chat.deepseek.com/');
    expect(siteUrl(form({ site: 'other', customUrl: ' https://chat.example.org/x ' }))).toBe('https://chat.example.org/x');
    expect(siteUrl(form({ site: 'other', customUrl: 'https:chat.example.org' }))).toBe('https://chat.example.org/');
    for (const bad of ['', 'http://x.org', 'not a url', 'javascript:alert(1)']) {
      expect(siteUrl(form({ site: 'other', customUrl: bad })), bad).toBeNull();
    }
  });

  test('siteName', () => {
    expect(siteName(form())).toBe('Claude');
    expect(siteName(form({ site: 'chatgpt' }))).toBe('ChatGPT');
    expect(siteName(form({ site: 'mistral' }))).toBe('Mistral');
    expect(siteName(form({ site: 'deepseek' }))).toBe('DeepSeek');
    expect(siteName(form({ site: 'other', customUrl: 'https://chat.example.org/x' }))).toBe('chat.example.org');
    expect(siteName(form({ site: 'other', customUrl: 'nope' }))).toBe('site');
  });

  test('formReady', () => {
    expect(formReady(form())).toBe(true);
    expect(formReady(form({ subject: '  ' }))).toBe(false);
    expect(formReady(form({ level: '' }))).toBe(false);
    expect(formReady(form({ uiLanguage: ' ' }))).toBe(false);
    expect(formReady(form({ subject: 'x'.repeat(201) }))).toBe(false);
    expect(formReady(form({ subject: 'x'.repeat(200) }))).toBe(true);
    expect(formReady(form({ level: 'x'.repeat(61) }))).toBe(false);
    expect(formReady(form({ site: 'other', customUrl: 'http://x.org' }))).toBe(false);
  });
});
