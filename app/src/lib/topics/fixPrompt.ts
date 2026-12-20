// The "fix" prompt the user pastes into the same chat when an import has problems
// (core spec § Topic creation flow step 7).
import { formatIssue, type Issue } from './validate';

const ASK =
  'Fix them and send the whole corrected file again: one JSON code block in the same format, and nothing after it. ' +
  'If it\'s too long for one reply, split it the way the instructions say ("continues": true, then I\'ll say "next").';

/** A reply in the middle of a long topic couldn't be read: ask for that reply only (the draft stays). */
export function buildResendPrompt(): string {
  return (
    "Your last reply was cut off or isn't valid JSON, so I couldn't read it. Send that last reply again: the same exercises, " +
    'as one JSON code block in the same format (with "continues": true if more parts follow), and nothing after it.\n'
  );
}

/** `part`: a part of a series. Its exercise ids repeat in every part, so the prompt names it. */
export function buildFixPrompt(errors: Issue[], opts: { cutOff: boolean; part?: { part: number; of: number; title: string } }): string {
  if (opts.cutOff) return `Your last reply was cut off before the end of the JSON, so I couldn't read it. ${ASK}\n`;
  const list = `Problems:\n${errors.map((e) => `- ${formatIssue(e)}\n`).join('')}`;
  const p = opts.part;
  if (!p) return `The topic file you sent has problems. ${ASK}\n\n${list}`;
  const name = p.title ? ` (“${p.title}”)` : '';
  return (
    `Part ${p.part} of ${p.of}${name} has problems. Fix them and send the whole corrected part ${p.part} again: ` +
    `one JSON code block in the same format, with the same "series" field, and nothing after it. ` +
    `If it's too long for one reply, split it the way the instructions say ("continues": true, then I'll say "next").\n\n${list}`
  );
}
