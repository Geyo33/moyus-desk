import { describe, expect, test } from 'vitest';
import { extractTopicBlocks } from '../src/lib/topics/extract';

const topic = (title: string) => JSON.stringify({ format: 'moyus-desk/topic', meta: { title }, exercises: [] });

describe('extractTopicBlocks', () => {
  test('whole text is one topic', () => {
    expect(extractTopicBlocks('{"format":"moyus-desk/topic","exercises":[]}')).toEqual([
      { ok: true, value: { format: 'moyus-desk/topic', exercises: [] } },
    ]);
  });

  test('strips a BOM', () => {
    expect(extractTopicBlocks('﻿{"exercises":[]}')).toHaveLength(1);
  });

  test('every fenced block, in order', () => {
    const text = `Plan:\n1. e1 → a\n\`\`\`json\n${topic('One')}\n\`\`\`\nand\n\`\`\`json\n${topic('Two')}\n\`\`\`\n`;
    const blocks = extractTopicBlocks(text);
    expect(blocks.map((b) => b.ok && (b.value.meta as { title: string }).title)).toEqual(['One', 'Two']);
  });

  test('a "Say next" line after the block is ignored (prompt v2.1)', () => {
    const blocks = extractTopicBlocks(`Plan…\n\`\`\`json\n${topic('P1')}\n\`\`\`\nSay "next" for part 2.\n`);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].ok).toBe(true);
  });

  test('ignores non-topic blocks', () => {
    const text = `\`\`\`python\nd = {x}\n\`\`\`\n\`\`\`json\n{"a":1}\n\`\`\`\n\`\`\`json\n${topic('T')}\n\`\`\``;
    const blocks = extractTopicBlocks(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].ok).toBe(true);
  });

  test('cut-off reply', () => {
    const blocks = extractTopicBlocks('Plan\n```json\n{"format":"moyus-desk/topic","exercises":[{"id":"e1"');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ ok: false, cutOff: true });
  });

  test('a broken but closed json block is not cut off', () => {
    const blocks = extractTopicBlocks('```json\n{"exercises": [,]}\n```');
    expect(blocks).toEqual([{ ok: false, cutOff: false, error: expect.stringMatching(/^Not valid JSON/), raw: '{"exercises": [,]}\n' }]);
  });

  test('bare JSON with text around', () => {
    expect(extractTopicBlocks('Here:\n{"exercises":[]}\nDone')).toEqual([{ ok: true, value: { exercises: [] } }]);
  });

  test('backticks inside a line are not fences', () => {
    const plan = 'Plan:\n1. a: see ```y``` here\n```json\n' + topic('T') + '\n```\n';
    expect(extractTopicBlocks(plan)).toHaveLength(1);
    const code = JSON.stringify({ format: 'moyus-desk/topic', exercises: [{ prompt: 'What does ```print(1)``` do?' }] });
    const blocks = extractTopicBlocks('Here\n```json\n' + code + '\n```\nbye');
    expect(blocks).toEqual([{ ok: true, value: JSON.parse(code) }]);
  });

  test('nothing found', () => {
    expect(extractTopicBlocks('hello')).toEqual([]);
    expect(extractTopicBlocks('a {b} c')).toEqual([]);
  });
});
