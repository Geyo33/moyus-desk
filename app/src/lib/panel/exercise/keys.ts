// Keyboard helpers shared by the exercise controls.

/** True when the key goes to a text field (number and letter shortcuts must not fire there). */
export function isTextField(t: EventTarget | null): boolean {
  if (t instanceof HTMLTextAreaElement) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(t.type);
}

export const hasModifier = (e: KeyboardEvent) => e.ctrlKey || e.altKey || e.metaKey;
