// Small topics for tests: `autoCount` true_false exercises (difficulty cycling 1, 2, 3) plus `openCount` open ones.
import { TopicSchema, type Topic } from '../../src/lib/topics/schema';

export function makeTopic(opts: { autoCount?: number; openCount?: number; id?: string; title?: string } = {}): Topic {
  const { autoCount = 6, openCount = 2, id, title = 'Test topic' } = opts;
  const exercises: object[] = [];
  for (let i = 0; i < autoCount; i++) {
    exercises.push({
      id: `a${i}`, lesson: 'l1', type: 'true_false', grading: 'auto', difficulty: (i % 3) + 1,
      prompt: `Auto ${i}`, answer: { value: i % 2 === 0 }, explanation: `Because ${i}`,
      variants: [{ prompt: `Auto ${i} variant`, answer: { value: i % 2 !== 0 }, explanation: 'V' }],
    });
  }
  for (let i = 0; i < openCount; i++) {
    exercises.push({
      id: `o${i}`, lesson: 'l1', type: 'open', grading: 'llm', difficulty: 2, prompt: `Open ${i}`, maxWords: 40,
      answer: { reference: 'R', rubric: [{ point: 'P', weight: 1 }], passMark: 0.6 }, explanation: 'E',
    });
  }
  return TopicSchema.parse({
    format: 'moyus-desk/topic',
    version: 1,
    meta: { title, ...(id ? { id } : {}) },
    lessons: [{ id: 'l1', title: 'Lesson one', summary: 'Secret summary' }],
    exercises,
    session: { exercisesPerCycle: 10, passScore: 0.7 },
  });
}
