// Test connection: grade one built-in sample through the real grading path.
import { ProviderError, type ErrorKind, type LLMProvider } from '../providers/types';
import type { GradeBatch } from './request';
import { gradeBatch } from './run';

export const SAMPLE_BATCH: GradeBatch = {
  uiLanguage: 'en',
  targetLanguage: null,
  level: null,
  items: [
    {
      id: 'sample-1',
      kind: 'open',
      prompt: 'In one or two sentences, explain why the sky looks blue on a clear day.',
      reference:
        'Sunlight is scattered by the air, and blue light is scattered much more than red, so blue reaches our eyes from every direction.',
      rubric: [
        'Says that sunlight is scattered by the air or its molecules',
        'Says that blue light is scattered more than other colours',
      ],
      answer: 'Air molecules scatter sunlight, and blue gets scattered the most, so the whole sky looks blue.',
    },
  ],
};

export async function testConnection(p: LLMProvider): Promise<{ ok: true } | { ok: false; kind: ErrorKind }> {
  try {
    await gradeBatch(p, SAMPLE_BATCH);
    return { ok: true };
  } catch (e) {
    return { ok: false, kind: e instanceof ProviderError ? e.kind : 'network' };
  }
}
