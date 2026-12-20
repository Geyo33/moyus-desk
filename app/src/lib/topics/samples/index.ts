// Built-in sample topics, bundled read-only. Imported as raw text so the hash is of the shipped file.
import generalKnowledge from './general-knowledge.json?raw';
import spanishBasics from './spanish-basics.json?raw';
import chinese from './chinese-conversation.json?raw';
import solar1 from './solar-system-1.json?raw';
import solar2 from './solar-system-2.json?raw';
import solar3 from './solar-system-3.json?raw';
import devQuickCheck from './dev-quick-check.json?raw';

/** minPerCycle: allowed under the usual 10 exercises per cycle (dev sample only). */
export type Sample = { name: string; text: string; minPerCycle?: number };

/** Source in the DB is `builtin:<name>`. */
export const SAMPLES: Sample[] = [
  { name: 'general-knowledge', text: generalKnowledge },
  { name: 'spanish-basics', text: spanishBasics },
  { name: 'chinese-conversation', text: chinese },
  { name: 'solar-system-1', text: solar1 },
  { name: 'solar-system-2', text: solar2 },
  { name: 'solar-system-3', text: solar3 },
];

/** The built-in series (the solar parts carry it in their files). */
export const SOLAR_SERIES_ID = '10f89119-1430-40a0-ba73-5c32aac66497';

/**
 * Stored sources only dev builds may show. Not gated on DEV: dev and release builds share the
 * database, so a release build needs the names to hide rows a dev build left behind.
 */
export const DEV_ONLY_SOURCES: readonly string[] = ['builtin:dev-quick-check'];

/**
 * Dev builds only: a 5-exercise topic (2 open) to test a full cycle in a few minutes.
 * Empty in release builds, so the bundler drops the file there.
 */
export const DEV_SAMPLES: Sample[] = import.meta.env.DEV ? [{ name: 'dev-quick-check', text: devQuickCheck, minPerCycle: 5 }] : [];
