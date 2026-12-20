// The provider interface the grading code talks to (core spec § Provider layer).
// Pure: no svelte, no Tauri.

export type Message = { role: 'user' | 'assistant'; content: string };

export type CompleteRequest = {
  system: string;
  messages: Message[];
  /** Used when the provider supports structured output. */
  jsonSchema?: object;
  temperature?: number;
};

export interface LLMProvider {
  id: string;
  /** The model's text reply. Rejects with a ProviderError. */
  complete(req: CompleteRequest): Promise<string>;
  listModels?(): Promise<string[]>;
}

/** Provider ids (preset ids, `custom`): same rule as the Rust side. */
export const PROVIDER_ID = /^[a-z0-9-]{1,40}$/;

/** The provider saved in settings. An API key record in the keychain has the same id as the preset;
 *  Sign in with ChatGPT keeps its tokens in its own keychain entries. */
export type ProviderConfig = { kind: 'api'; presetId: string; model: string } | { kind: 'siwc'; model: string };

export const ALL_KINDS = [
  'bad_key',
  'unknown_model',
  'network',
  'timeout',
  'rate_limit',
  'quota',
  'server',
  'bad_request',
  'invalid_reply',
  'not_configured',
  'usage_limit',
  'signed_out',
] as const;
export type ErrorKind = (typeof ALL_KINDS)[number];

/** A failed provider call. The message is plain words for the kind, never the provider's reply. */
export class ProviderError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
