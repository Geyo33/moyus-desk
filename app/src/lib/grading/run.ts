// One grading request with one retry on an unusable reply (core spec § Model grading). Pure.
import { providerError } from '../providers/errors';
import type { LLMProvider, Message } from '../providers/types';
import { checkReply, type ItemResult } from './checks';
import { buildUserMessage, GRADING_PROMPT, GRADING_SCHEMA, RETRY_MESSAGE, type GradeBatch } from './request';

/** Rejects with the provider's ProviderError, or `invalid_reply` when the retry fails too. */
export async function gradeBatch(p: LLMProvider, b: GradeBatch): Promise<Map<string, ItemResult>> {
  if (b.items.length === 0) return new Map();
  const messages: Message[] = [{ role: 'user', content: buildUserMessage(b) }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await p.complete({ system: GRADING_PROMPT, messages, jsonSchema: GRADING_SCHEMA, temperature: 0 });
    const c = checkReply(text, b.items);
    if (c.ok) return c.results;
    messages.push({ role: 'assistant', content: text }, { role: 'user', content: RETRY_MESSAGE(c.errors) });
  }
  throw providerError('invalid_reply');
}
