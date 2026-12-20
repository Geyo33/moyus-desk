// User settings: defaults, ranges, and storage in the `settings` table (values as JSON).
import type { Db } from './db/db';
import { PROVIDER_ID, type ProviderConfig } from './providers/types';
import { CHAT_SITES, DEFAULT_FORM, EXERCISES, LIMITS, PASS_PERCENT, type ChatSite, type CreateForm } from './topics/createPrompt';

/** The create form as remembered for next time: everything but the subject and open answers. */
export type SavedForm = Omit<CreateForm, 'subject' | 'openAllowed'>;
/** The last create form's values, applied by the import that saves its topic (then cleared). */
export type PendingCreate = { exercisesPerCycle: number; passScore: number; subject: string; at: string };

export type Settings = {
  askIntervalMin: number;
  /** null = no daily limit. */
  pushesPerDay: number | null;
  alwaysOnTop: boolean;
  /** Companion size in CSS px per sprite px; the window uses the nearest sharp step (scene.ts). */
  size: number;
  debugTag: boolean;
  /** Dev builds only: ask interval in seconds instead of minutes; null = off. */
  devIntervalSec: number | null;
  /** A short chime when the companion asks for help. */
  soundCue: boolean;
  /** Short exam: the exam phase runs at 1 s per exercise instead of 6 s. */
  fastExam: boolean;
  /** A soft pop when you click the companion's face. */
  boopSound: boolean;
  /** The connected provider (no key: that stays in the keychain); null = none. */
  provider: ProviderConfig | null;
  /** The one-time "what is sent" notice was accepted. */
  providerNoticeSeen: boolean;
  /** The last model saved for each provider preset id; kept when the connection is set to None. */
  providerModels: Record<string, string>;
  /** The service last saved in the Provider view, so the panel reopens on it; null = none yet. */
  providerPreset: string | null;
  /** The create form's last values (pre-fill); null = none yet. */
  createForm: SavedForm | null;
  /** Set by the create form's copy, cleared by the import save that uses it. */
  pendingCreate: PendingCreate | null;
  /** The first-launch flow was finished (or skipped: set on databases that already had data). */
  onboarded: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  askIntervalMin: 15,
  pushesPerDay: 40,
  alwaysOnTop: true,
  size: 2,
  debugTag: false,
  devIntervalSec: null,
  soundCue: true,
  fastExam: false,
  boopSound: true,
  provider: null,
  providerNoticeSeen: false,
  providerModels: {},
  providerPreset: null,
  createForm: null,
  pendingCreate: null,
  onboarded: false,
};

const clampInt = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

const normalizers: { [K in keyof Settings]: (raw: unknown) => Settings[K] } = {
  askIntervalMin: (v) => clampInt(v, 1, 60, DEFAULT_SETTINGS.askIntervalMin),
  pushesPerDay: (v) => (v === null ? null : clampInt(v, 1, 60, 40)),
  alwaysOnTop: (v) => bool(v, DEFAULT_SETTINGS.alwaysOnTop),
  size: (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(8, Math.max(0.25, v)) : DEFAULT_SETTINGS.size),
  debugTag: (v) => bool(v, DEFAULT_SETTINGS.debugTag),
  devIntervalSec: (v) => (v === null ? null : clampInt(v, 5, 3600, 0) || null),
  soundCue: (v) => bool(v, DEFAULT_SETTINGS.soundCue),
  fastExam: (v) => bool(v, DEFAULT_SETTINGS.fastExam),
  boopSound: (v) => bool(v, DEFAULT_SETTINGS.boopSound),
  provider: normalizeProvider,
  providerNoticeSeen: (v) => bool(v, DEFAULT_SETTINGS.providerNoticeSeen),
  providerModels: normalizeProviderModels,
  providerPreset: (v) => (typeof v === 'string' && PROVIDER_ID.test(v) ? v : null),
  createForm: normalizeCreateForm,
  pendingCreate: normalizePendingCreate,
  onboarded: (v) => bool(v, DEFAULT_SETTINGS.onboarded),
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const cut = (v: unknown, max: number, fallback: string) => (typeof v === 'string' ? v.slice(0, max) : fallback);

/** Pre-fill only, so values are brought into range rather than refused. */
function normalizeCreateForm(v: unknown): SavedForm | null {
  if (!isObj(v)) return null;
  const d = DEFAULT_FORM;
  const site: ChatSite = v.site === 'other' || (typeof v.site === 'string' && Object.hasOwn(CHAT_SITES, v.site)) ? (v.site as ChatSite) : d.site;
  return {
    level: cut(v.level, LIMITS.short, d.level),
    uiLanguage: cut(v.uiLanguage, LIMITS.short, d.uiLanguage),
    targetLanguage: cut(v.targetLanguage, LIMITS.short, d.targetLanguage),
    material: bool(v.material, d.material),
    exercises: clampInt(v.exercises, EXERCISES.min, EXERCISES.max, d.exercises),
    passPercent: clampInt(v.passPercent, PASS_PERCENT.min, PASS_PERCENT.max, d.passPercent),
    site,
    customUrl: cut(v.customUrl, 500, d.customUrl),
  };
}

/** Overrides a topic's session, so anything out of range is refused (the file's values win). */
function normalizePendingCreate(v: unknown): PendingCreate | null {
  if (!isObj(v)) return null;
  const { exercisesPerCycle: n, passScore: p, subject, at } = v;
  if (!Number.isInteger(n) || (n as number) < EXERCISES.min || (n as number) > EXERCISES.max) return null;
  if (typeof p !== 'number' || !(p > 0 && p <= 1)) return null;
  if (typeof subject !== 'string' || typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return null;
  return { exercisesPerCycle: n as number, passScore: p, subject: subject.slice(0, LIMITS.subject), at };
}

function normalizeProvider(v: unknown): ProviderConfig | null {
  if (typeof v !== 'object' || v === null) return null;
  const { kind, presetId, model } = v as Record<string, unknown>;
  if (typeof model !== 'string') return null;
  const m = model.trim();
  if (m.length < 1 || m.length > 200) return null;
  if (kind === 'siwc') return { kind, model: m };
  if (kind !== 'api' || typeof presetId !== 'string' || !PROVIDER_ID.test(presetId)) return null;
  return { kind, presetId, model: m };
}

function normalizeProviderModels(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [id, model] of Object.entries(v)) {
    if (!PROVIDER_ID.test(id) || typeof model !== 'string') continue;
    const m = model.trim();
    if (m.length >= 1 && m.length <= 200) out[id] = m;
  }
  return out;
}

/** Brings any value into the setting's type and range; unusable values give the default. */
export function normalizeSetting<K extends keyof Settings>(key: K, raw: unknown): Settings[K] {
  return normalizers[key](raw);
}

const isKey = (k: string): k is keyof Settings => Object.hasOwn(DEFAULT_SETTINGS, k);

export async function loadSettings(db: Db): Promise<Settings> {
  const s: Settings = { ...DEFAULT_SETTINGS };
  let oldScale: string | undefined;
  let hasSize = false;
  let oldFast: string | undefined;
  let hasFast = false;
  for (const { key, value } of await db.select<{ key: string; value: string }>('select key, value from settings')) {
    if (key === 'scale') oldScale = value;
    if (key === 'size') hasSize = true;
    if (key === 'devFastExam') oldFast = value;
    if (key === 'fastExam') hasFast = true;
    if (!isKey(key)) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(value);
    } catch {
      continue; // keep the default
    }
    (s as Record<keyof Settings, unknown>)[key] = normalizeSetting(key, raw);
  }
  // Before the 192×108 scene, Size was `scale` 3 or 4; 4 maps to the next step up. The row stays, unused.
  if (!hasSize && oldScale === '4') s.size = 3;
  // Short exam was the dev-only `devFastExam` until 2026-12-09. The row stays, unused.
  if (!hasFast && oldFast === 'true') s.fastExam = true;
  return s;
}

/** Stores the normalized value and returns it. */
export async function saveSetting<K extends keyof Settings>(db: Db, key: K, value: Settings[K]): Promise<Settings[K]> {
  const v = normalizeSetting(key, value);
  await db.execute(
    'insert into settings (key, value) values ($1, $2) on conflict(key) do update set value = excluded.value',
    [key, JSON.stringify(v)],
  );
  return v;
}
