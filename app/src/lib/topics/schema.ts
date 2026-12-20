// Topic file schema (core spec § Topic file format, topic-creation-prompt v2).
// Unknown keys are dropped. Content rules (indexes in range, unique ids…) live in validate.ts.
import { z } from '../zod';
import { DEFAULT_EXERCISES_PER_CYCLE, DEFAULT_PASS_SCORE } from '../config';

export const AUTO_TYPES = ['mcq', 'true_false', 'numeric', 'short_text', 'cloze', 'ordering', 'matching'] as const;
export type AutoType = (typeof AUTO_TYPES)[number];

const str = z.string();
const text = z.string().min(1);

// Fields a variant carries for each type (everything but id, lesson, type, grading, difficulty, variants).
const content = {
  mcq: {
    choices: z.array(str).min(2),
    answer: z.object({ correct: z.array(z.number().int()) }),
  },
  true_false: {
    answer: z.object({ value: z.boolean() }),
  },
  numeric: {
    answer: z.object({
      value: z.number(),
      tolerance: z.number().default(0),
      unit: z.string().nullable().default(null),
    }),
  },
  short_text: {
    answer: z.object({
      accepted: z.array(str).min(1),
      caseSensitive: z.boolean().default(false),
      accents: z.boolean().default(true),
    }),
  },
  cloze: {
    answer: z.object({
      blanks: z.array(z.array(str)).min(1),
      accents: z.boolean().default(true),
    }),
  },
  ordering: {
    answer: z.object({ order: z.array(str) }),
  },
  matching: {
    answer: z.object({ pairs: z.array(z.tuple([str, str])) }),
  },
  open: {
    maxWords: z.number().int().positive().optional(),
    maxChars: z.number().int().positive().optional(),
    answer: z.object({
      reference: str,
      rubric: z.array(z.object({ point: text, weight: z.number().positive() })),
      passMark: z.number().min(0).max(1),
    }),
  },
} as const;

const variantBase = { prompt: text, explanation: str };

function exercise<T extends keyof typeof content>(type: T) {
  const variant = z.object({ ...variantBase, ...content[type] });
  return z.object({
    id: text,
    lesson: text,
    type: z.literal(type),
    grading: z.enum(['auto', 'llm']),
    difficulty: z.number().int().min(1).max(3),
    ...variantBase,
    ...content[type],
    ...(type === 'short_text' ? { llmFallback: z.boolean().optional() } : {}),
    variants: z.array(variant).max(2).default([]),
  });
}

export const ExerciseSchema = z.discriminatedUnion('type', [
  exercise('mcq'),
  exercise('true_false'),
  exercise('numeric'),
  exercise('short_text'),
  exercise('cloze'),
  exercise('ordering'),
  exercise('matching'),
  exercise('open'),
]);

/** The topic file schema; `minPerCycle` lowers the exercisesPerCycle floor (dev quick-check sample only). */
export function topicSchema(minPerCycle = 10) {
  return z.object({
    // 'desktop-student/topic' is the pre-rename id (before 2026-11-26); still read, stored as the new one.
    format: z.enum(['moyus-desk/topic', 'desktop-student/topic']).transform(() => 'moyus-desk/topic' as const),
    version: z.literal(1),
    meta: z.object({
      id: str.optional(),
      title: text,
      description: str.optional(),
      level: str.optional(),
      uiLanguage: str.default('en'),
      targetLanguage: str.nullable().default(null),
      tags: z.array(str).optional(),
      author: str.optional(),
      createdWith: str.optional(),
      date: str.optional(),
      sources: z.array(str).optional(),
    }),
    series: z.object({ id: str.optional(), part: z.number().int().positive(), of: z.number().int().positive() }).optional(),
    lessons: z.array(z.object({ id: text, title: text, summary: str })).min(1),
    exercises: z.array(ExerciseSchema).min(1),
    session: z
      .object({
        exercisesPerCycle: z.number().int().min(minPerCycle).max(40).default(DEFAULT_EXERCISES_PER_CYCLE),
        passScore: z.number().min(0).max(1).default(DEFAULT_PASS_SCORE),
      })
      .default({ exercisesPerCycle: DEFAULT_EXERCISES_PER_CYCLE, passScore: DEFAULT_PASS_SCORE }),
    /** First half of a long reply (creation prompt); the validator reports it. */
    continues: z.boolean().optional(),
  });
}

export const TopicSchema = topicSchema();

export type Topic = z.infer<typeof TopicSchema>;
export type Exercise = Topic['exercises'][number];
export type ExerciseType = Exercise['type'];

/** A cloze prompt split at its blanks (three or more underscores): n blanks → n + 1 parts. */
export function clozeParts(prompt: string): string[] {
  return prompt.split(/_{3,}/);
}

/** The exercise as shown for that variant (0 = original): the variant's fields over the original's. */
export function contentOf(ex: Exercise, variantIndex: number): Exercise {
  if (variantIndex === 0) return ex;
  const v = ex.variants[variantIndex - 1];
  if (!Number.isInteger(variantIndex) || variantIndex < 0 || !v) {
    throw new RangeError(`${ex.id} has no variant ${variantIndex}`);
  }
  return { ...ex, ...v } as Exercise;
}
