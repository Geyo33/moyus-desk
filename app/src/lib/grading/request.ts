// The grading request (grading-prompt.md § Request and reply). Pure.
import promptText from './prompt-v3.txt?raw';

/** Grading prompt v3 (v2 with the app's new name), sent as the system message. */
export const GRADING_PROMPT: string = promptText;

export type GradeItem =
  | { id: string; kind: 'open'; prompt: string; reference: string; rubric: string[]; answer: string }
  | { id: string; kind: 'short_text'; prompt: string; accepted: string[]; answer: string };

export type GradeBatch = {
  uiLanguage: string;
  targetLanguage: string | null;
  level: string | null;
  items: GradeItem[];
};

/** The user message: the batch as JSON, with only the documented fields (never weights or pass marks). */
export function buildUserMessage(b: GradeBatch): string {
  return JSON.stringify({
    uiLanguage: b.uiLanguage,
    targetLanguage: b.targetLanguage,
    level: b.level,
    items: b.items.map((it) =>
      it.kind === 'open'
        ? { id: it.id, kind: it.kind, prompt: it.prompt, reference: it.reference, rubric: it.rubric, answer: it.answer }
        : { id: it.id, kind: it.kind, prompt: it.prompt, accepted: it.accepted, answer: it.answer },
    ),
  });
}

/** Output schema for providers with structured output. */
export const GRADING_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          notes: { type: 'string' },
          points: { type: 'array', items: { type: 'number', enum: [0, 0.5, 1] } },
          feedback: { type: 'string' },
        },
        required: ['id', 'notes', 'points', 'feedback'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
};

/** Sent after an unusable reply, in the same conversation. */
export function RETRY_MESSAGE(errors: string[]): string {
  return [
    'Your reply could not be used:',
    ...errors,
    'Send the complete JSON object again, following the OUTPUT rules, with nothing before or after it.',
  ].join('\n');
}
