// Provider presets: data in static/providers/presets.json (core spec § Provider layer), checked here.
import { z } from '../zod';
import type { CompatCaps } from './openaiCompat';
import { PROVIDER_ID as ID } from './types';

export const PresetSchema = z.object({
  id: z.string().regex(ID),
  name: z.string().min(1),
  /** Null only for the custom URL entry. Presets use https. */
  baseUrl: z
    .string()
    .regex(/^https:\/\/[^/?#\s]+(\/[^?#\s]*)?$/)
    .refine((u) => !u.endsWith('/'))
    .nullable(),
  json: z.enum(['schema', 'object', 'none']),
  temperature: z.boolean(),
  models: z.boolean(),
  /** Header name for the key when it isn't `Authorization: Bearer`. */
  authHeader: z.string().regex(/^[A-Za-z0-9-]{1,40}$/).optional(),
  keyUrl: z.string().regex(/^https:\/\//).optional(),
  /** The provider's docs page listing its models (no default model: names go stale). */
  modelsUrl: z.string().regex(/^https:\/\//).optional(),
  freeTier: z.string().optional(),
  /** Shown next to presets whose free tier may use prompts for training. */
  dataNotice: z.string().optional(),
});
export type Preset = z.infer<typeof PresetSchema>;

const FileSchema = z.object({
  format: z.literal('moyus-desk/presets'),
  version: z.literal(1),
  presets: z.array(PresetSchema).min(1),
});

/** Throws on a bad file or duplicate ids. */
export function parsePresets(raw: unknown): Preset[] {
  const { presets } = FileSchema.parse(raw);
  const seen = new Set<string>();
  for (const p of presets) {
    if (seen.has(p.id)) throw new Error(`duplicate preset id: ${p.id}`);
    seen.add(p.id);
  }
  return presets;
}

export async function loadPresets(fetchFn: (url: string) => Promise<Response> = fetch): Promise<Preset[]> {
  const res = await fetchFn('/providers/presets.json');
  if (!res.ok) throw new Error(`presets: HTTP ${res.status}`);
  return parsePresets(await res.json());
}

export function capsOf(p: Preset): CompatCaps {
  return { json: p.json, temperature: p.temperature, models: p.models };
}
