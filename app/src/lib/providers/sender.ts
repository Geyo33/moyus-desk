// How adapters reach the network: Rust sends to the saved base URL + a relative path.
export type SendReply = { status: number; body: string; retryAfterSec?: number };

/** Rejects with a ProviderError (network, timeout, not_configured…). */
export type Sender = (r: { providerId: string; method: 'GET' | 'POST'; path: string; body?: string }) => Promise<SendReply>;
