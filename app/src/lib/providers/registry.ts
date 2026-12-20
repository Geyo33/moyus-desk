// Settings → the provider the grading code uses.
import { createOpenAICompat } from './openaiCompat';
import { capsOf, type Preset } from './presets';
import { createSiwc } from './siwc';
import type { Sender } from './sender';
import type { LLMProvider, ProviderConfig } from './types';

export function providerFor(cfg: ProviderConfig | null, presets: Preset[], send: Sender): LLMProvider | null {
  if (!cfg) return null;
  if (cfg.kind === 'siwc') return createSiwc(cfg.model);
  const preset = presets.find((p) => p.id === cfg.presetId);
  if (!preset) return null;
  return createOpenAICompat({ providerId: preset.id, model: cfg.model, caps: capsOf(preset), send });
}
