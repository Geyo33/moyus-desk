// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ExerciseView from '../src/lib/panel/exercise/ExerciseView.svelte';
import type { ExercisePayload, PanelExercise } from '../src/lib/study/present';

function setup(exercise: PanelExercise, targetLanguage: string | null = null, openLeftOut = 0) {
  const onaction = vi.fn();
  const payload: ExercisePayload = { mode: 'cycle', topicTitle: 'Topic', lessonTitle: 'Lesson one', targetLanguage, exercise, openLeftOut };
  render(ExerciseView, { props: { payload, onaction } });
  return { onaction, user: userEvent.setup() };
}
const submit = () => screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement;

describe('ExerciseView', () => {
  test('shows the lesson title and the prompt', () => {
    setup({ type: 'true_false', prompt: 'Is it?' });
    expect(screen.getByText('Lesson one')).toBeTruthy();
    expect(screen.getByText('Is it?')).toBeTruthy();
  });

  test('mcq: number keys toggle, click toggles, Enter submits', async () => {
    const { onaction, user } = setup({ type: 'mcq', prompt: 'Which?', choices: ['a', 'b', 'c'] });
    expect(submit().disabled).toBe(true);
    await user.keyboard('2');
    expect((screen.getByLabelText('b') as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByLabelText('a'));
    await user.keyboard('{Enter}');
    expect(onaction).toHaveBeenCalledTimes(1);
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { selected: [0, 1] } });
  });

  test('mcq: unchecking everything disables Submit', async () => {
    const { user } = setup({ type: 'mcq', prompt: 'Which?', choices: ['a', 'b'] });
    await user.keyboard('1');
    expect(submit().disabled).toBe(false);
    await user.keyboard('1');
    expect(submit().disabled).toBe(true);
  });

  test('true_false: F picks False, Enter submits', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.keyboard('f');
    expect(screen.getByRole('button', { name: 'False' }).getAttribute('aria-pressed')).toBe('true');
    await user.keyboard('{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { value: false } });
  });

  test('true_false: clicking True selects without submitting', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.click(screen.getByRole('button', { name: 'True' }));
    expect(onaction).not.toHaveBeenCalled();
    await user.click(submit());
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { value: true } });
  });

  test('numeric: unit shown, Enter submits the text', async () => {
    const { onaction, user } = setup({ type: 'numeric', prompt: 'How far?', unit: 'km' });
    expect(screen.getByText('km')).toBeTruthy();
    await user.type(screen.getByLabelText('Answer'), '12.5{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { text: '12.5' } });
  });

  test('short_text: Enter submits; Enter on an empty field does nothing', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' });
    const input = screen.getByLabelText('Answer');
    await user.type(input, '{Enter}');
    expect(onaction).not.toHaveBeenCalled();
    await user.type(input, 'fui{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { text: 'fui' } });
  });

  test('cloze: Tab between blanks, Enter submits', async () => {
    const { onaction, user } = setup({ type: 'cloze', parts: ['Yo ', ' al ', '.'] });
    await user.click(screen.getByLabelText('Blank 1'));
    await user.keyboard('fui{Tab}cine{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { blanks: ['fui', 'cine'] } });
  });

  test('ordering: Alt+arrows move the focused card, buttons move too', async () => {
    const { onaction, user } = setup({ type: 'ordering', prompt: 'Order', items: ['a', 'b', 'c'] });
    screen.getByRole('listitem', { name: 'c' }).focus();
    await user.keyboard('{Alt>}{ArrowUp}{ArrowUp}{/Alt}'); // c, a, b
    expect(document.activeElement).toBe(screen.getByRole('listitem', { name: 'c' }));
    await user.click(screen.getByRole('button', { name: 'Move a down' })); // c, b, a
    await user.click(submit());
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { order: ['c', 'b', 'a'] } });
  });

  test('matching: link left then right; clicking a linked left item unlinks it', async () => {
    const { onaction, user } = setup({ type: 'matching', prompt: 'Match', left: ['1', '2'], right: ['y', 'x'] });
    await user.click(screen.getByRole('button', { name: '1' }));
    await user.click(screen.getByRole('button', { name: 'x' }));
    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'y' }));
    expect(submit().disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: '2' }));
    expect(submit().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'y' }));
    await user.click(submit());
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { pairs: [['1', 'x'], ['2', 'y']] } });
  });

  test('matching: clicking a linked right item with nothing picked unlinks it', async () => {
    const { user } = setup({ type: 'matching', prompt: 'Match', left: ['1', '2'], right: ['y', 'x'] });
    await user.click(screen.getByRole('button', { name: '1' }));
    await user.click(screen.getByRole('button', { name: 'x' }));
    await user.click(screen.getByRole('button', { name: '2' }));
    await user.click(screen.getByRole('button', { name: 'y' }));
    expect(submit().disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'x' }));
    expect(submit().disabled).toBe(true);
  });

  test('matching: arrows move focus, Enter picks', async () => {
    const { onaction, user } = setup({ type: 'matching', prompt: 'Match', left: ['1', '2'], right: ['y', 'x'] });
    screen.getByRole('button', { name: '1' }).focus();
    await user.keyboard('{Enter}{ArrowRight}{ArrowDown}{Enter}'); // 1 → x
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'x' }));
    await user.keyboard('{ArrowLeft}{Enter}{ArrowRight}{ArrowUp}{Enter}'); // 2 → y
    await user.click(submit());
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { pairs: [['1', 'x'], ['2', 'y']] } });
  });

  test('accent row inserts at the caret and keeps focus; Shift gives capitals', async () => {
    const { user } = setup({ type: 'short_text', prompt: 'Say' }, 'es');
    const input = screen.getByLabelText('Answer') as HTMLInputElement;
    await user.type(input, 'maana');
    input.setSelectionRange(2, 2);
    await user.click(screen.getByRole('button', { name: 'ñ' }));
    expect(input.value).toBe('mañana');
    expect(document.activeElement).toBe(input);
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'é' }));
    await user.keyboard('{/Shift}');
    expect(input.value).toBe('mañÉana');
  });

  test('no accent row for Chinese', () => {
    setup({ type: 'short_text', prompt: 'Say' }, 'zh');
    expect(screen.queryByRole('group', { name: 'Accented letters' })).toBeNull();
  });

  test('true_false: Enter submits after clicking a choice (focus on the button)', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.click(screen.getByRole('button', { name: 'True' }));
    await user.keyboard('{Enter}');
    expect(onaction).toHaveBeenCalledTimes(1);
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { value: true } });
  });

  test('true_false: Tab to False, Enter picks and submits', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    screen.getByRole('button', { name: 'False' }).focus();
    await user.keyboard('{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { value: false } });
  });

  test('Enter or Esc during IME composition does nothing', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' }, 'zh');
    const input = screen.getByLabelText('Answer');
    await user.type(input, 'ni');
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onaction).not.toHaveBeenCalled();
  });

  test('Later', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'later' });
  });

  test('Skip', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'skip' });
  });

  test('Esc closes', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.keyboard('{Escape}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'close' });
  });

  test('Esc with an answer asks first; Keep keeps the text and focus', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' });
    const input = screen.getByLabelText('Answer') as HTMLInputElement;
    await user.type(input, 'hola');
    await user.keyboard('{Escape}');
    expect(onaction).not.toHaveBeenCalled();
    expect(screen.getByText('Close and lose your answer?')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep' }));
    await user.keyboard('{Enter}');
    expect(onaction).not.toHaveBeenCalled();
    expect(screen.queryByText('Close and lose your answer?')).toBeNull();
    expect(input.value).toBe('hola');
    expect(document.activeElement).toBe(input);
  });

  test('Keep after Esc from a footer button goes back to the answer field, and Enter there submits nothing new', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' });
    const input = screen.getByLabelText('Answer') as HTMLInputElement;
    await user.type(input, 'hola');
    screen.getByRole('button', { name: 'Later' }).focus();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(document.activeElement).toBe(input);
    expect(onaction).not.toHaveBeenCalled();
  });

  test('Esc twice with an answer closes; so does Close', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' });
    await user.type(screen.getByLabelText('Answer'), 'hola');
    await user.keyboard('{Escape}{Escape}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'close' });
  });

  test('Close button in the question closes', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' });
    await user.keyboard('t{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'close' });
  });

  test('cloze: Enter in a blank moves to the next empty one, then submits when all are filled', async () => {
    const { onaction, user } = setup({ type: 'cloze', parts: ['A ', ' b ', ' c ', '.'] });
    const blank = (n: number) => screen.getByLabelText(`Blank ${n}`);
    await user.click(blank(1));
    await user.keyboard('x{Enter}');
    expect(document.activeElement).toBe(blank(2));
    expect(onaction).not.toHaveBeenCalled();
    await user.click(blank(3));
    await user.keyboard('z{Enter}');
    expect(document.activeElement).toBe(blank(2)); // wraps around to the empty one
    await user.keyboard('y{Enter}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { blanks: ['x', 'y', 'z'] } });
  });

  test('cloze: Ctrl+Enter submits a half-filled cloze', async () => {
    const { onaction, user } = setup({ type: 'cloze', parts: ['A ', ' b ', '.'] });
    await user.click(screen.getByLabelText('Blank 1'));
    await user.keyboard('x{Control>}{Enter}{/Control}');
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { blanks: ['x', ''] } });
  });

  test('only one action is sent (Enter pressed twice)', async () => {
    const { onaction, user } = setup({ type: 'short_text', prompt: 'Say' });
    await user.type(screen.getByLabelText('Answer'), 'a{Enter}{Enter}');
    expect(onaction).toHaveBeenCalledTimes(1);
  });
});

describe('open exercise', () => {
  const open = (o: Partial<{ maxWords: number | null; maxChars: number | null }> = {}): PanelExercise =>
    ({ type: 'open', prompt: 'Write.', maxWords: null, maxChars: null, ...o });
  const box = () => screen.getByRole('textbox', { name: 'Answer' }) as HTMLTextAreaElement;

  test('word count as you type', async () => {
    const { user } = setup(open());
    await user.type(box(), 'one two');
    expect(screen.getByText('2 words')).toBeTruthy();
  });

  test('over maxWords: red counter, Submit still enabled', async () => {
    const { user } = setup(open({ maxWords: 3 }));
    await user.type(box(), 'a b c d');
    const counter = screen.getByText('4 / 3 words');
    expect(counter.classList.contains('over')).toBe(true);
    expect(submit().disabled).toBe(false);
  });

  test('maxChars counts characters', async () => {
    const { user } = setup(open({ maxChars: 5 }), 'zh');
    await user.type(box(), '我喜欢喝绿茶');
    expect(screen.getByText('6 / 5 characters').classList.contains('over')).toBe(true);
  });

  test('Enter is a new line; Ctrl+Enter submits the text', async () => {
    const { onaction, user } = setup(open());
    await user.type(box(), 'line one{Enter}line two');
    expect(onaction).not.toHaveBeenCalled();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(onaction).toHaveBeenCalledTimes(1);
    expect(onaction).toHaveBeenCalledWith({ kind: 'submit', answer: { text: 'line one\nline two' } });
  });

  test('Ctrl+Enter that ends an IME composition submits nothing', async () => {
    const { onaction, user } = setup(open());
    await user.type(box(), 'x');
    await fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true, isComposing: true });
    expect(onaction).not.toHaveBeenCalled();
  });

  test('empty text: Submit disabled', async () => {
    const { user } = setup(open());
    await user.type(box(), '   ');
    expect(submit().disabled).toBe(true);
  });

  test('accent row inserts into the textarea', async () => {
    const { user } = setup(open(), 'es');
    await user.type(box(), 'ma');
    await user.click(screen.getByRole('button', { name: 'ñ' }));
    expect(box().value).toBe('mañ');
  });

  test('provider banner: shown when open exercises are left out, button opens the Provider view', async () => {
    const { onaction, user } = setup({ type: 'true_false', prompt: 'Is it?' }, null, 2);
    expect(screen.getByText('2 open exercises are left out until a provider is connected.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Connect a provider' }));
    expect(onaction).toHaveBeenCalledWith({ kind: 'provider' });
  });

  test('no banner when nothing is left out', () => {
    setup({ type: 'true_false', prompt: 'Is it?' });
    expect(screen.queryByRole('button', { name: 'Connect a provider' })).toBeNull();
  });
});
