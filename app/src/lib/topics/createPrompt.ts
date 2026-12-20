// The create-topic form's prompt: prompt v2.1, filled from the form. This file is the
// source; docs/topic-creation-prompt.md carries a copy. Tests keep it in step with the schema.
import promptText from './creation-prompt-v2.txt?raw';

export type ChatSite = 'claude' | 'chatgpt' | 'gemini' | 'mistral' | 'deepseek' | 'other';

export const CHAT_SITES: Record<Exclude<ChatSite, 'other'>, { name: string; url: string }> = {
  claude: { name: 'Claude', url: 'https://claude.ai/new' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/app' },
  mistral: { name: 'Mistral', url: 'https://chat.mistral.ai/chat' },
  deepseek: { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
};

export type CreateForm = {
  subject: string;
  level: string;
  uiLanguage: string;
  targetLanguage: string;
  material: boolean;
  openAllowed: boolean;
  /** Exercises per cycle (and per topic file), 10–40. */
  exercises: number;
  /** Whole percent, 1–100. */
  passPercent: number;
  site: ChatSite;
  customUrl: string;
};

export const DEFAULT_FORM: CreateForm = {
  subject: '',
  level: '',
  uiLanguage: 'English',
  targetLanguage: '',
  material: false,
  openAllowed: false,
  exercises: 20,
  passPercent: 70,
  site: 'claude',
  customUrl: '',
};

export const LIMITS = { subject: 200, short: 60 } as const;
export const EXERCISES = { min: 10, max: 40 } as const;
export const PASS_PERCENT = { min: 1, max: 100 } as const;

export const CREATION_PROMPT: string = promptText;

/** One line, trimmed: the settings block keeps one value per line. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

export function buildCreationPrompt(f: CreateForm): string {
  const values: Record<string, string> = {
    SUBJECT: oneLine(f.subject),
    LEVEL: oneLine(f.level),
    UI_LANGUAGE: oneLine(f.uiLanguage),
    TARGET_LANGUAGE: oneLine(f.targetLanguage) || 'none',
    EXERCISE_COUNT: String(f.exercises),
    PASS_SCORE: String(f.passPercent / 100),
    OPEN_ALLOWED: f.openAllowed ? 'yes' : 'no',
    MATERIAL: f.material ? 'yes' : 'no, use your own knowledge of the subject',
  };
  // One pass, so text the user typed is never scanned for placeholders again.
  return CREATION_PROMPT.replace(/\{\{([A-Z_]+)\}\}/g, (_, k: string) => {
    if (!(k in values)) throw new Error(`creation prompt: unknown placeholder ${k}`);
    return values[k];
  });
}

function customUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && u.hostname ? u : null;
  } catch {
    return null;
  }
}

/** The address to open; null when "Other" has no usable https:// address. */
export function siteUrl(f: CreateForm): string | null {
  if (f.site !== 'other') return CHAT_SITES[f.site].url;
  return customUrl(f.customUrl)?.href ?? null;
}

export function siteName(f: CreateForm): string {
  if (f.site !== 'other') return CHAT_SITES[f.site].name;
  return customUrl(f.customUrl)?.hostname ?? 'site';
}

const filled = (s: string, max: number) => s.trim().length > 0 && s.length <= max;

export function formReady(f: CreateForm): boolean {
  return (
    filled(f.subject, LIMITS.subject) &&
    filled(f.level, LIMITS.short) &&
    filled(f.uiLanguage, LIMITS.short) &&
    f.targetLanguage.length <= LIMITS.short &&
    siteUrl(f) !== null
  );
}
