// Sign in with ChatGPT (core spec § Provider layer): the provider and the view's API, over
// the Rust commands in src-tauri/src/siwc. Removable with that folder and ProviderSiwc.svelte.
import { invoke } from '@tauri-apps/api/core';
import { providerError } from './errors';
import type { ErrorKind, LLMProvider } from './types';

export type SiwcCall = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

const PASS: readonly ErrorKind[] = [
  'signed_out',
  'usage_limit',
  'network',
  'timeout',
  'rate_limit',
  'server',
  'bad_request',
  'unknown_model',
  'invalid_reply',
];

/** Rust error kinds → provider error kinds. */
export function kindFromSiwc(k: unknown): ErrorKind {
  return PASS.includes(k as ErrorKind) ? (k as ErrorKind) : 'bad_request';
}

function field(e: unknown, name: string): unknown {
  return typeof e === 'object' && e !== null ? (e as Record<string, unknown>)[name] : undefined;
}

function toProviderError(e: unknown) {
  const retry = field(e, 'retryAfterSec');
  return providerError(kindFromSiwc(field(e, 'kind')), typeof retry === 'number' ? retry : undefined);
}

/** The grading provider. The prompt goes in `instructions`; schema and temperature are dropped. */
export function createSiwc(model: string, call: SiwcCall = invoke): LLMProvider {
  return {
    id: 'siwc',
    async complete(req) {
      try {
        return await call<string>('siwc_complete', { model, instructions: req.system, input: req.messages });
      } catch (e) {
        throw toProviderError(e);
      }
    },
    async listModels() {
      try {
        return await call<string[]>('siwc_models');
      } catch (e) {
        throw toProviderError(e);
      }
    },
  };
}

export type SignInFailure = 'not_eligible' | 'denied' | 'cancelled' | 'timeout' | 'network' | 'failed';
export type SignInResult = { ok: true } | { ok: false; kind: SignInFailure };
const SIGN_IN_KINDS: readonly SignInFailure[] = ['not_eligible', 'denied', 'cancelled', 'timeout', 'network'];

/** What the Provider view needs. The UI only ever sees signed in / signed out / a failure kind. */
export type SiwcApi = {
  status(): Promise<'signed_in' | 'signed_out'>;
  /** Opens the browser and resolves when the sign-in ends (or is cancelled). */
  signIn(): Promise<SignInResult>;
  cancel(): Promise<void>;
  signOut(): Promise<void>;
  /** Rejects with a ProviderError. */
  listModels(): Promise<string[]>;
};

export function siwcApi(call: SiwcCall = invoke): SiwcApi {
  return {
    status: () => call<string>('siwc_status').then((s) => (s === 'signed_in' ? 'signed_in' : 'signed_out'), () => 'signed_out' as const),
    async signIn() {
      try {
        await call('siwc_sign_in');
        return { ok: true };
      } catch (e) {
        const k = field(e, 'kind') as SignInFailure;
        return { ok: false, kind: SIGN_IN_KINDS.includes(k) ? k : 'failed' };
      }
    },
    cancel: () => call<void>('siwc_cancel'),
    signOut: () => call<void>('siwc_sign_out'),
    listModels: () => createSiwc('', call).listModels!(),
  };
}
