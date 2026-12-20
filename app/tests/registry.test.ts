import { expect, test, vi } from 'vitest';
import { providerFor } from '../src/lib/providers/registry';
import type { Preset } from '../src/lib/providers/presets';
import type { Sender } from '../src/lib/providers/sender';

const presets: Preset[] = [
  { id: 'gemini', name: 'G', baseUrl: 'https://g.com/v1', json: 'schema', temperature: false, models: true },
  { id: 'anthropic', name: 'A', baseUrl: 'https://a.com/v1', json: 'schema', temperature: false, models: false },
];
const send = vi.fn<Sender>(async () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: 'x' } }] }) }));

test('null config or unknown preset → null', () => {
  expect(providerFor(null, presets, send)).toBeNull();
  expect(providerFor({ kind: 'api', presetId: 'nope', model: 'm' }, presets, send)).toBeNull();
});

test('a preset → adapter on that provider id, model and caps', async () => {
  const p = providerFor({ kind: 'api', presetId: 'gemini', model: 'm1' }, presets, send)!;
  expect(p.id).toBe('gemini');
  expect(typeof p.listModels).toBe('function');
  await p.complete({ system: 's', messages: [], jsonSchema: {}, temperature: 0 });
  const body = JSON.parse(send.mock.calls[0][0].body!);
  expect(send.mock.calls[0][0].providerId).toBe('gemini');
  expect(body.model).toBe('m1');
  expect(body).not.toHaveProperty('temperature');
  expect(providerFor({ kind: 'api', presetId: 'anthropic', model: 'm' }, presets, send)!.listModels).toBeUndefined();
});
