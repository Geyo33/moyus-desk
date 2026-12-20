// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import UpdateBubble from '../src/lib/companion/UpdateBubble.svelte';

test('asks once-a-week checks; OK and Turn off answer', async () => {
  const onanswer = vi.fn();
  render(UpdateBubble, { props: { onanswer } });
  expect(screen.getByText("I'll look for updates once a week. OK?")).toBeTruthy();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'OK' }));
  await user.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(onanswer.mock.calls).toEqual([[true], [false]]);
});
