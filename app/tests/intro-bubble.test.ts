// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import IntroBubble from '../src/lib/companion/IntroBubble.svelte';

const STEPS = [
  { step: 1, text: /I'm going to study right here on your desk\./, button: 'Hi Moyu!' },
  { step: 2, text: /Now and then I'll raise my hand and ask for help\. \(Shh, it's really an exercise for you\.\)/, button: 'Next' },
  { step: 3, text: /After a while I take an exam built from your answers\. Pass it and we earn ★ for my wardrobe\./, button: 'Sounds good' },
  { step: 4, text: /So, what should I study first\?/, button: 'Pick a topic' },
] as const;

describe('IntroBubble', () => {
  for (const s of STEPS) {
    test(`step ${s.step}: its text and button; the button calls onnext`, async () => {
      const onnext = vi.fn();
      const { container } = render(IntroBubble, { props: { step: s.step, onnext } });
      expect(container.textContent).toMatch(s.text);
      await userEvent.setup().click(screen.getByRole('button', { name: s.button }));
      expect(onnext).toHaveBeenCalledOnce();
    });
  }

  test('step 1 greets in bold', () => {
    render(IntroBubble, { props: { step: 1, onnext: () => {} } });
    expect(screen.getByText("Hi! I'm Moyu.").tagName).toBe('B');
  });
});
