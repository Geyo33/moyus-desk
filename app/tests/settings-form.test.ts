// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import SettingsForm from '../src/lib/panel/SettingsForm.svelte';
import { DEFAULT_SETTINGS } from '../src/lib/settings';

function setup(dev = false) {
  const onchange = vi.fn();
  const onprovider = vi.fn();
  render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS }, dev, onchange, onprovider } });
  return { onchange, onprovider, user: userEvent.setup() };
}

describe('SettingsForm', () => {
  test('toggling always on top calls onchange', async () => {
    const { onchange, user } = setup();
    await user.click(screen.getByLabelText('Always on top'));
    expect(onchange).toHaveBeenCalledWith('alwaysOnTop', false);
  });

  test('No daily limit disables asks per day and sends null', async () => {
    const { onchange, user } = setup();
    await user.click(screen.getByLabelText('No daily limit'));
    expect(onchange).toHaveBeenCalledWith('pushesPerDay', null);
  });

  test('with no daily limit the asks per day field is disabled and empty', () => {
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS, pushesPerDay: null }, dev: false, onchange: vi.fn(), onprovider: vi.fn() } });
    const field = screen.getByLabelText('Asks per day') as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(field.value).toBe('');
    expect((screen.getByLabelText('No daily limit') as HTMLInputElement).checked).toBe(true);
  });

  test('unticking No daily limit restores 40', async () => {
    const onchange = vi.fn();
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS, pushesPerDay: null }, dev: false, onchange, onprovider: vi.fn() } });
    await userEvent.setup().click(screen.getByLabelText('No daily limit'));
    expect(onchange).toHaveBeenCalledWith('pushesPerDay', 40);
  });

  test('ask every accepts 1', async () => {
    const { onchange, user } = setup();
    const field = screen.getByLabelText('Ask every (minutes)');
    await user.clear(field);
    await user.type(field, '1');
    await user.tab();
    expect(onchange).toHaveBeenLastCalledWith('askIntervalMin', 1);
  });

  test('toggling the sound cue calls onchange', async () => {
    const { onchange, user } = setup();
    await user.click(screen.getByLabelText('Sound when asking'));
    expect(onchange).toHaveBeenCalledWith('soundCue', false);
  });

  test('toggling the face-click sound calls onchange', async () => {
    const { onchange, user } = setup();
    await user.click(screen.getByLabelText('Sound on face click'));
    expect(onchange).toHaveBeenCalledWith('boopSound', false);
  });

  describe('size', () => {
    afterEach(() => vi.unstubAllGlobals());
    const at = (dpr: number, size: number) => {
      vi.stubGlobal('devicePixelRatio', dpr);
      const onchange = vi.fn();
      render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS, size }, dev: false, onchange, onprovider: vi.fn() } });
      return { onchange, user: userEvent.setup() };
    };
    const checked = () => (screen.getAllByRole('radio') as HTMLInputElement[]).filter((r) => r.checked).map((r) => r.labels?.[0]?.textContent?.trim());

    test('at 125 % the steps are named by window size, the default is Small', () => {
      at(1.25, 2);
      expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).labels?.[0]?.textContent?.trim())).toEqual([
        'Small · 307 × 173',
        'Medium · 461 × 259',
        'Large · 614 × 346',
      ]);
      expect(checked()).toEqual(['Small · 307 × 173']);
    });

    test('picking Large saves its size in css px per sprite px', async () => {
      const { onchange, user } = at(1.25, 2);
      await user.click(screen.getByLabelText('Large · 614 × 346'));
      expect(onchange).toHaveBeenCalledWith('size', 3.2);
    });

    test('size 3 at 100 % checks Medium (the 192 px step is too small for the bubble)', () => {
      at(1, 3);
      expect(checked()).toEqual(['Medium · 576 × 324']);
    });
  });

  test('typing an interval commits on Enter', async () => {
    const { onchange, user } = setup();
    const input = screen.getByLabelText('Ask every (minutes)');
    await user.clear(input);
    await user.type(input, '20{Enter}');
    expect(onchange).toHaveBeenCalledWith('askIntervalMin', 20);
    expect(onchange).not.toHaveBeenCalledWith('askIntervalMin', 2);
  });

  test('an out-of-range value shows what will be saved', async () => {
    const { onchange, user } = setup();
    const input = screen.getByLabelText('Ask every (minutes)') as HTMLInputElement;
    await user.clear(input);
    await user.type(input, '75{Enter}');
    expect(onchange).toHaveBeenCalledWith('askIntervalMin', 60);
    expect(input.value).toBe('60');
  });

  describe('saving while typing (a quick window close loses no value)', () => {
    afterEach(() => vi.useRealTimers());
    const typing = () => {
      vi.useFakeTimers();
      const onchange = vi.fn();
      render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS }, dev: false, onchange, onprovider: vi.fn() } });
      return { onchange, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
    };

    test('a pause after typing saves, without rewriting the field', async () => {
      const { onchange, user } = typing();
      const input = screen.getByLabelText('Asks per day') as HTMLInputElement;
      await user.clear(input);
      await user.type(input, '5');
      expect(onchange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(400);
      expect(onchange).toHaveBeenCalledWith('pushesPerDay', 5);
      await user.type(input, '0');
      vi.advanceTimersByTime(400);
      expect(onchange).toHaveBeenLastCalledWith('pushesPerDay', 50);
      expect(input.value).toBe('50');
    });

    test('a value that would be clamped is not saved while typing; blur saves and shows it', async () => {
      vi.useFakeTimers();
      // onchange feeds the saved value back as the panel route does.
      let settings = { ...DEFAULT_SETTINGS };
      const onchange = vi.fn();
      const r = render(SettingsForm, { props: { settings, dev: false, onchange, onprovider: vi.fn() } });
      onchange.mockImplementation((k, v) => {
        settings = { ...settings, [k]: v };
        r.rerender({ settings });
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const input = screen.getByLabelText('Ask every (minutes)') as HTMLInputElement;
      await user.clear(input);
      await user.type(input, '4');
      vi.advanceTimersByTime(400);
      expect(onchange).toHaveBeenLastCalledWith('askIntervalMin', 4);
      await user.type(input, '5');
      vi.advanceTimersByTime(400);
      expect(onchange).toHaveBeenLastCalledWith('askIntervalMin', 45);
      expect(input.value).toBe('45');
      onchange.mockClear();
      await user.type(input, '0');
      vi.advanceTimersByTime(400);
      expect(onchange).not.toHaveBeenCalled(); // 450 would be clamped: not saved while typing
      expect(input.value).toBe('450');
      await user.tab();
      expect(onchange).toHaveBeenLastCalledWith('askIntervalMin', 60);
      expect(input.value).toBe('60');
    });

    test('Enter before the pause saves once', async () => {
      const { onchange, user } = typing();
      const input = screen.getByLabelText('Asks per day') as HTMLInputElement;
      await user.clear(input);
      await user.type(input, '7{Enter}');
      vi.advanceTimersByTime(1000);
      expect(onchange).toHaveBeenCalledTimes(1);
    });
  });

  test('dev field hidden in release', () => {
    setup(false);
    expect(screen.queryByLabelText('Dev: ask every (seconds)')).toBeNull();
  });

  test('dev field empty means off', async () => {
    const { onchange, user } = setup(true);
    const input = screen.getByLabelText('Dev: ask every (seconds)');
    await user.type(input, '30{Enter}');
    expect(onchange).toHaveBeenCalledWith('devIntervalSec', 30);
    await user.clear(input);
    await user.tab();
    expect(onchange).toHaveBeenLastCalledWith('devIntervalSec', null);
  });

  test('dev interval Off button turns it off', async () => {
    const onchange = vi.fn();
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS, devIntervalSec: 600 }, dev: true, onchange, onprovider: vi.fn() } });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Turn off dev interval' }));
    expect(onchange).toHaveBeenCalledWith('devIntervalSec', null);
  });

  test('short exam checkbox in release, its own setting', async () => {
    const { onchange, user } = setup(false);
    await user.click(screen.getByLabelText('Short exam (1 s per exercise)'));
    expect(onchange).toHaveBeenCalledWith('fastExam', true);
  });

  test('state tag checkbox is dev-only', async () => {
    const { onchange, user } = setup(true);
    await user.click(screen.getByLabelText('Dev: show state tag'));
    expect(onchange).toHaveBeenCalledWith('debugTag', true);
  });

  test('state tag checkbox hidden in release', () => {
    setup(false);
    expect(screen.queryByLabelText(/state tag/i)).toBeNull();
  });

  test('Provider… button opens the provider view', async () => {
    const { onprovider, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Provider…' }));
    expect(onprovider).toHaveBeenCalledOnce();
  });

});

describe('SettingsForm: launch at startup', () => {
  function fakeAutostart(o: { supported?: boolean; on?: boolean } = {}) {
    let on = o.on ?? false;
    return { supported: o.supported ?? true, isEnabled: vi.fn(async () => on), set: vi.fn(async (v: boolean) => { on = v; }) };
  }

  test('reads the OS state and toggles it', async () => {
    const autostart = fakeAutostart({ on: true });
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS }, dev: false, onchange: vi.fn(), onprovider: vi.fn(), autostart } });
    const box = (await screen.findByLabelText('Start Moyu when Windows starts')) as HTMLInputElement;
    await vi.waitFor(() => expect(box.checked).toBe(true));
    await userEvent.setup().click(box);
    expect(autostart.set).toHaveBeenCalledWith(false);
  });

  test('a build that cannot register it shows the toggle disabled with a note', async () => {
    const autostart = fakeAutostart({ supported: false });
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS }, dev: true, onchange: vi.fn(), onprovider: vi.fn(), autostart } });
    expect(((await screen.findByLabelText('Start Moyu when Windows starts')) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Release builds only')).toBeTruthy();
  });

  test('a failed change puts the box back and says so', async () => {
    const autostart = { ...fakeAutostart(), set: vi.fn(async () => { throw new Error('denied'); }) };
    render(SettingsForm, { props: { settings: { ...DEFAULT_SETTINGS }, dev: false, onchange: vi.fn(), onprovider: vi.fn(), autostart } });
    const box = (await screen.findByLabelText('Start Moyu when Windows starts')) as HTMLInputElement;
    await userEvent.setup().click(box);
    await vi.waitFor(() => expect(box.checked).toBe(false));
    expect(screen.getByText("Couldn't change that. Try again.")).toBeTruthy();
  });
});

describe('where the updates section sits', () => {
  const status = { supported: true, version: '0.1.0', weekly: true, ask: false, found: null as string | null, phase: 'idle' as const, pct: 0 };
  const props = (found: string | null) => ({
    settings: { ...DEFAULT_SETTINGS }, dev: false, onchange: vi.fn(), onprovider: vi.fn(),
    update: { status: { ...status, found }, onaction: vi.fn(), onopen: vi.fn() },
  });
  /** Whether the section comes before the first setting. */
  const onTop = () =>
    !!(screen.getByText("Moyu's Desk 0.1.0").compareDocumentPosition(screen.getByLabelText('Ask every (minutes)')) & Node.DOCUMENT_POSITION_FOLLOWING);

  test('first when an update is known as Settings opens', () => {
    render(SettingsForm, { props: props('0.2.1') });
    expect(onTop()).toBe(true);
  });
  test('last otherwise, and it stays there when Check now finds one', async () => {
    const r = render(SettingsForm, { props: props(null) });
    expect(onTop()).toBe(false);
    await r.rerender(props('0.2.1'));
    expect(screen.getByText('Version 0.2.1 is out.')).toBeTruthy();
    expect(onTop()).toBe(false);
  });
});
