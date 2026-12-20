// Error kinds in plain words, and HTTP replies sorted into kinds.
import { ProviderError, type ErrorKind } from './types';

/** The problem, then a hint for someone trying again by hand (the app retries on its own). */
const TEXT: Record<ErrorKind, string | [string, string]> = {
  bad_key: 'the key was refused',
  unknown_model: "the model wasn't found",
  network: 'no network connection',
  timeout: 'the provider took too long to answer',
  rate_limit: ['too many requests', 'try again in a minute'],
  quota: 'the account is out of credit or quota',
  server: ['the provider had a problem', 'try again later'],
  bad_request: 'the provider refused the request',
  invalid_reply: "the reply wasn't valid grading JSON",
  not_configured: 'no provider saved',
  usage_limit: "your ChatGPT plan's usage limit is reached",
  signed_out: "you're signed out of ChatGPT",
};

/** The problem and its hint, for the Provider view. */
export function errorText(kind: ErrorKind): string {
  const t = TEXT[kind];
  return typeof t === 'string' ? t : t.join(', ');
}

/** The problem only, for lines where the app retries by itself. */
export function problemText(kind: ErrorKind): string {
  const t = TEXT[kind];
  return typeof t === 'string' ? t : t[0];
}

export function providerError(kind: ErrorKind, retryAfterSec?: number): ProviderError {
  return new ProviderError(kind, errorText(kind), retryAfterSec);
}

const BAD_KEY = /api[ _-]?key|invalid[ _-]key|unauthori[sz]ed|authentication/;
const QUOTA = /insufficient_quota|quota|billing|credit|balance/;
/** On a 429, only these mean the money ran out. Gemini says "exceeded your current quota… billing"
 *  for per-minute limits too, so the bare word "quota" is a rate limit there. */
const OUT_OF_CREDIT = /insufficient_quota|insufficient[ _]balance|credit balance/;
const MODEL_MISSING = /not[ _]?found|does not exist|unknown|no such|invalid model/;

/** Sorts a non-2xx reply. The body is only matched, never kept (it may echo the request). */
export function errorFromStatus(status: number, body: string, retryAfterSec?: number): ProviderError {
  const text = body.toLowerCase();
  let kind: ErrorKind;
  if (status === 401 || status === 403) kind = 'bad_key';
  else if (status === 402) kind = 'quota';
  else if (status === 429) kind = OUT_OF_CREDIT.test(text) ? 'quota' : 'rate_limit';
  else if (status >= 500) kind = 'server';
  // Gemini answers a bad key with 400; several providers say "model not found" in a 400 or 404.
  else if (BAD_KEY.test(text)) kind = 'bad_key';
  else if (text.includes('model') && (status === 404 || MODEL_MISSING.test(text))) kind = 'unknown_model';
  else if (QUOTA.test(text)) kind = 'quota';
  else kind = 'bad_request';
  return providerError(kind, retryAfterSec);
}
