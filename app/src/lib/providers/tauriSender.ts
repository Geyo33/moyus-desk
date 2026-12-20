// The Sender the app uses: Rust's `provider_send` command (src-tauri/src/providers).
import { invoke } from '@tauri-apps/api/core';
import { providerError } from './errors';
import type { Sender, SendReply } from './sender';
import type { ErrorKind } from './types';

/** Rust error kinds → provider error kinds. */
export function kindFromRust(kind: unknown): ErrorKind {
  switch (kind) {
    case 'not_configured':
    case 'network':
    case 'timeout':
      return kind;
    case 'too_large':
      return 'invalid_reply';
    default:
      return 'bad_request'; // bad_url, keychain, or anything unexpected
  }
}

export const tauriSender: Sender = async ({ providerId, method, path, body }) => {
  try {
    const r = await invoke<{ status: number; body: string; retryAfterSec: number | null }>('provider_send', {
      id: providerId,
      method,
      path,
      body: body ?? null,
    });
    return { status: r.status, body: r.body, retryAfterSec: r.retryAfterSec ?? undefined } satisfies SendReply;
  } catch (e) {
    const kind = typeof e === 'object' && e !== null ? (e as { kind?: unknown }).kind : undefined;
    throw providerError(kindFromRust(kind));
  }
};
