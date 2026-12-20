// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ResultsView from '../src/lib/panel/ResultsView.svelte';
import type { ResultsPayload } from '../src/lib/study/results';

const payload: ResultsPayload = {
  examId: 2,
  topicTitle: 'Spanish',
  kind: 'retake',
  date: '2026-11-23T10:00:00.000Z',
  score: 0.75,
  passed: true,
  passScore: 0.7,
  points: 19,
  bonus: null,
  items: [
    { lessonTitle: 'Tenses', prompt: 'Ayer yo ___', yourAnswer: 'fui', rightAnswer: 'fui', score: 1, explanation: 'Preterite.', kind: 'auto', passed: true, feedback: null },
    { lessonTitle: 'Tenses', prompt: 'Order these', yourAnswer: 'b → a', rightAnswer: 'a → b', score: 0.5, explanation: 'Time order.', kind: 'auto', passed: false, feedback: null },
  ],
  lessons: [{ title: 'Tenses', summary: 'Preterite vs imperfect.' }],
  history: [
    { examId: 2, date: '2026-11-23T10:00:00.000Z', kind: 'retake', score: 0.75, passed: true, points: 19 },
    { examId: 1, date: '2026-11-22T10:00:00.000Z', kind: 'first', score: 0.5, passed: false, points: 0 },
  ],
};

function setup() {
  const onaction = vi.fn();
  render(ResultsView, { props: { payload, onaction } });
  return { onaction, user: userEvent.setup() };
}

describe('ResultsView', () => {
  test('header, items with both answers and marks, lessons', () => {
    setup();
    expect(screen.getByText('Passed')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    const items = screen.getAllByRole('article');
    expect(items).toHaveLength(2);
    expect(within(items[1]).getByText('b → a')).toBeTruthy();
    expect(within(items[1]).getByText('a → b')).toBeTruthy();
    expect(within(items[1]).getByText('50%')).toBeTruthy();
    expect(within(items[0]).getByText('✓')).toBeTruthy();
    expect(within(items[0]).getByText(/Your answer/)).toBeTruthy();
    expect(within(items[0]).getByText(/Right answer/)).toBeTruthy();
    expect(screen.getByText('Preterite vs imperfect.')).toBeTruthy();
  });

  test('an older exam in the history sends show; the current one is disabled', async () => {
    const { onaction, user } = setup();
    const history = screen.getByRole('list', { name: 'Past exams' });
    const buttons = within(history).getAllByRole('button');
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);
    await user.click(buttons[1]);
    expect(onaction).toHaveBeenCalledWith({ kind: 'show', examId: 1 });
  });

  test('Close and Esc send close', async () => {
    const { onaction, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.keyboard('{Escape}');
    expect(onaction.mock.calls).toEqual([[{ kind: 'close' }], [{ kind: 'close' }]]);
  });
});

describe('ResultsView: open items', () => {
  test('reference answer, feedback and a tick with the percentage', () => {
    const open: ResultsPayload = {
      ...payload,
      items: [{ lessonTitle: 'L', prompt: 'Write', yourAnswer: 'mine', rightAnswer: 'ref', score: 0.75, explanation: 'E', kind: 'open', passed: true, feedback: 'Good start.' }],
    };
    render(ResultsView, { props: { payload: open, onaction: vi.fn() } });
    const [item] = screen.getAllByRole('article');
    expect(within(item).getByText('Reference answer:')).toBeTruthy();
    expect(within(item).getByText('Good start.')).toBeTruthy();
    expect(within(item).getByText('✓ 75%')).toBeTruthy();
  });
  test('a missed open item gets a cross', () => {
    const open: ResultsPayload = {
      ...payload,
      items: [{ lessonTitle: 'L', prompt: 'Write', yourAnswer: 'mine', rightAnswer: 'ref', score: 0.5, explanation: 'E', kind: 'open', passed: false, feedback: null }],
    };
    render(ResultsView, { props: { payload: open, onaction: vi.fn() } });
    expect(screen.getByText('✗ 50%')).toBeTruthy();
    expect(screen.queryByText('Feedback:')).toBeNull();
  });
});

describe('ResultsView points', () => {
  test('header and history show points; a fail row shows none', () => {
    setup();
    expect(screen.getByText('+19 ★')).toBeTruthy();
    const buttons = within(screen.getByRole('list', { name: 'Past exams' })).getAllByRole('button');
    expect(buttons[0].textContent).toMatch(/ · \+19 ★$/);
    expect(buttons[1].textContent).not.toMatch(/★/);
  });

  test('the first-pass bonus shows in the header', () => {
    render(ResultsView, { props: { payload: { ...payload, bonus: 30 }, onaction: () => {} } });
    expect(screen.getByText('+30 ★ first pass')).toBeTruthy();
  });
});
