import { describe, expect, test } from 'vitest';
import { errorFromStatus, errorText, problemText } from '../src/lib/providers/errors';
import { ALL_KINDS, ProviderError } from '../src/lib/providers/types';

describe('errorFromStatus', () => {
  test.each([
    [401, '{}', 'bad_key'],
    [403, '{}', 'bad_key'],
    [400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}', 'bad_key'],
    [400, '[{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT"}}]', 'bad_key'],
    [404, '{"error":{"message":"The model `x` does not exist or you do not have access to it."}}', 'unknown_model'],
    [400, '{"error":{"message":"model not found: x"}}', 'unknown_model'],
    [404, '{"error":{"type":"not_found_error","message":"model: x"}}', 'unknown_model'],
    [400, '{"error":{"message":"bad field"}}', 'bad_request'],
    [422, 'not json at all', 'bad_request'],
    [429, '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}', 'quota'],
    [402, '{}', 'quota'],
    [429, '{}', 'rate_limit'],
    [429, '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}', 'rate_limit'],
    [429, '[{"error":{"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}}]', 'rate_limit'],
    [429, '{"error":{"type":"insufficient_quota"}}', 'quota'],
    [500, 'oops', 'server'],
    [503, '', 'server'],
    [529, '{"type":"error","error":{"type":"overloaded_error"}}', 'server'],
  ])('status %i %s → %s', (status, body, kind) => {
    const e = errorFromStatus(status, body);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.kind).toBe(kind);
  });

  test('keeps retry-after', () => {
    expect(errorFromStatus(429, '', 30).retryAfterSec).toBe(30);
    expect(errorFromStatus(429, '').retryAfterSec).toBeUndefined();
  });

  test('message is the kind text, never the body', () => {
    const e = errorFromStatus(400, '{"error":{"message":"secret-ish detail"}}');
    expect(e.message).not.toContain('secret-ish');
    expect(e.message).toBe(errorText('bad_request'));
  });
});

test('every kind has text', () => {
  for (const k of ALL_KINDS) expect(errorText(k)).toMatch(/\w/);
  expect(errorText('bad_key')).toBe('the key was refused');
  expect(errorText('invalid_reply')).toBe("the reply wasn't valid grading JSON");
});

test('problemText drops the retry hint, errorText keeps it', () => {
  expect(errorText('rate_limit')).toBe('too many requests, try again in a minute');
  expect(problemText('rate_limit')).toBe('too many requests');
  expect(errorText('server')).toBe('the provider had a problem, try again later');
  expect(problemText('server')).toBe('the provider had a problem');
  expect(problemText('bad_key')).toBe(errorText('bad_key'));
});
