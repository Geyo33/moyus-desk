import { expect, test } from 'vitest';
import { buildUserMessage, GRADING_PROMPT, GRADING_SCHEMA, RETRY_MESSAGE, type GradeBatch } from '../src/lib/grading/request';

const batch: GradeBatch = {
  uiLanguage: 'en',
  targetLanguage: 'zh',
  level: 'B1',
  items: [
    { id: 'ex-014', kind: 'open', prompt: 'P', reference: 'R', rubric: ['a', 'b'], answer: 'A' },
    { id: 'ex-019', kind: 'short_text', prompt: 'P2', accepted: ['同意'], answer: '赞同' },
  ],
};

test('prompt is v3 with the new name only', () => {
  expect(GRADING_PROMPT.startsWith('You grade learners\' answers for "Moyu\'s Desk", a study app.')).toBe(true);
  expect(GRADING_PROMPT).not.toContain('Desktop Student');
  expect(GRADING_PROMPT.trimEnd().endsWith('No other keys, no text before or after the JSON, no code fences.')).toBe(true);
  expect(GRADING_PROMPT).toContain('=== OUTPUT ===');
});

test('user message is the batch as JSON, fields in order', () => {
  const msg = buildUserMessage(batch);
  expect(JSON.parse(msg)).toEqual(batch);
  expect(Object.keys(JSON.parse(msg))).toEqual(['uiLanguage', 'targetLanguage', 'level', 'items']);
  expect(Object.keys(JSON.parse(msg).items[0])).toEqual(['id', 'kind', 'prompt', 'reference', 'rubric', 'answer']);
  expect(Object.keys(JSON.parse(msg).items[1])).toEqual(['id', 'kind', 'prompt', 'accepted', 'answer']);
});

test('only the batch fields are sent, whatever the items carry', () => {
  const extra = { ...batch.items[0], weight: 2, passMark: 0.6, explanation: 'secret' } as unknown as GradeBatch['items'][number];
  const msg = buildUserMessage({ ...batch, items: [extra] });
  for (const k of ['weight', 'passMark', 'explanation', 'secret']) expect(msg).not.toContain(k);
});

test('schema is the documented one', () => {
  expect(GRADING_SCHEMA.required).toEqual(['results']);
  expect(GRADING_SCHEMA.properties.results.items.required).toEqual(['id', 'notes', 'points', 'feedback']);
  expect(GRADING_SCHEMA.properties.results.items.properties.points.items).toEqual({ type: 'number', enum: [0, 0.5, 1] });
});

test('retry message lists the errors', () => {
  expect(RETRY_MESSAGE(['a', 'b'])).toBe(
    'Your reply could not be used:\na\nb\nSend the complete JSON object again, following the OUTPUT rules, with nothing before or after it.',
  );
});
