import { describe, expect, test } from 'vitest';
import { buildFixPrompt } from '../src/lib/topics/fixPrompt';

const TAIL =
  'Fix them and send the whole corrected file again: one JSON code block in the same format, and nothing after it. ' +
  'If it\'s too long for one reply, split it the way the instructions say ("continues": true, then I\'ll say "next").';

describe('buildFixPrompt', () => {
  test('lists problems, with the exercise id when there is one', () => {
    expect(buildFixPrompt([{ exerciseId: 'ex7', message: 'correct index out of range' }, { message: 'Duplicate lesson id "l2"' }], { cutOff: false })).toBe(
      `The topic file you sent has problems. ${TAIL}\n\nProblems:\n- ex7: correct index out of range\n- Duplicate lesson id "l2"\n`,
    );
  });

  test('variant problems name the variant', () => {
    expect(buildFixPrompt([{ exerciseId: 'ex12', variant: 1, message: 'rubric is missing' }], { cutOff: false })).toContain('- ex12, variant 1: rubric is missing');
  });

  test('a cut-off reply asks for the file again, with no list', () => {
    expect(buildFixPrompt([{ message: 'x' }], { cutOff: true })).toBe(
      `Your last reply was cut off before the end of the JSON, so I couldn't read it. ${TAIL}\n`,
    );
  });
});
