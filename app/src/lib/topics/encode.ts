// Topics are stored base64-encoded (core spec: encoded, not encrypted), so a glance at the
// database or an exported file doesn't spoil the answers. UTF-8 safe.
import type { Topic } from './schema';

/** Any JSON value as base64 of its UTF-8 JSON text. */
export function encodeJson(v: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Back from `encodeJson`; throws on bad base64, bad UTF-8 or bad JSON. */
export function decodeJson(b64: string): unknown {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export const encodeTopic = (t: Topic): string => encodeJson(t);

export const decodeTopic = (b64: string): Topic => decodeJson(b64) as Topic;
