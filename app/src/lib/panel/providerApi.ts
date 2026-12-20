// What the Provider view needs from the outside world. The panel route builds the real one
// (Tauri commands, settings table, grading path); tests pass fakes.
import { invoke } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Db } from '../db/db';
import { testConnection } from '../grading/sample';
import type { Preset } from '../providers/presets';
import { providerFor } from '../providers/registry';
import { tauriSender } from '../providers/tauriSender';
import { providerError } from '../providers/errors';
import { siwcApi, type SiwcApi } from '../providers/siwc';
import type { ErrorKind, ProviderConfig } from '../providers/types';
import { saveSetting, type Settings } from '../settings';

export type ProviderApi = {
  /** The saved record for a provider id, without its key. */
  status(id: string): Promise<{ baseUrl: string; keySaved: boolean } | null>;
  /** key null = keep the saved key (dropped by Rust if the URL or header changed). Rejects with Rust's message. */
  save(id: string, baseUrl: string, authHeader: string | null, key: string | null): Promise<{ keySaved: boolean }>;
  forget(id: string): Promise<void>;
  setConfig(cfg: ProviderConfig | null): Promise<void>;
  setNoticeSeen(): Promise<void>;
  /** Stores the last saved model for a preset, or `siwc` (settings.providerModels). */
  rememberModel(presetId: string, model: string): Promise<void>;
  /** Stores the service last saved (settings.providerPreset). */
  rememberPreset(presetId: string): Promise<void>;
  listModels(cfg: ProviderConfig): Promise<string[]>;
  test(cfg: ProviderConfig): Promise<{ ok: true } | { ok: false; kind: ErrorKind }>;
  openUrl(url: string): Promise<void>;
  /** Sign in with ChatGPT; absent = the choice isn't offered. */
  siwc?: SiwcApi;
};

/** The real API. `settings` is read and replaced through the getter/setter so the page stays in step. */
export function tauriProviderApi(db: Db, presets: Preset[], settings: { get(): Settings; set(s: Settings): void }): ProviderApi {
  async function store<K extends keyof Settings>(key: K, value: Settings[K]) {
    const v = await saveSetting(db, key, value);
    const next = { ...settings.get(), [key]: v };
    settings.set(next);
    // The companion window owns the live state; tell it.
    await emitTo('main', 'settings-changed', next);
  }
  return {
    status: (id) => invoke('provider_status', { id }),
    save: (id, baseUrl, authHeader, key) => invoke('provider_save', { id, baseUrl, authHeader, key }),
    forget: (id) => invoke('provider_forget', { id }),
    async setConfig(cfg) {
      await store('provider', cfg);
      // Even an unchanged provider (a new key for the same preset) means: try waiting exams again.
      if (cfg) await emitTo('main', 'provider-saved');
    },
    setNoticeSeen: () => store('providerNoticeSeen', true),
    rememberPreset: (presetId) => store('providerPreset', presetId),
    rememberModel: (presetId, model) => store('providerModels', { ...settings.get().providerModels, [presetId]: model }),
    async listModels(cfg) {
      const p = providerFor(cfg, presets, tauriSender);
      if (!p?.listModels) throw providerError('not_configured');
      return p.listModels();
    },
    async test(cfg) {
      const p = providerFor(cfg, presets, tauriSender);
      return p ? testConnection(p) : { ok: false, kind: 'not_configured' };
    },
    openUrl: (url) => openUrl(url),
    siwc: siwcApi(),
  };
}
