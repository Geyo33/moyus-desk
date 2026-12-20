<script lang="ts">
  // Settings controls. Number fields commit on Enter or when they lose focus; a pause in typing
  // also saves (so closing the window right after typing keeps the value), without rewriting the field.
  import { DEFAULT_SETTINGS, normalizeSetting, type Settings } from '$lib/settings';
  import { pickStep, sizeSteps } from '$lib/companion/scene';
  import type { AutostartApi } from '$lib/autostart';
  import { onMount, type ComponentProps } from 'svelte';
  import UpdateSection from './UpdateSection.svelte';

  type Props = {
    settings: Settings;
    dev: boolean;
    onchange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
    /** Opens the Provider view. */
    onprovider: () => void;
    /** Launch at startup (the OS holds the state); no row without it. */
    autostart?: AutostartApi;
    /** Updates and the version line; nothing without it. */
    update?: ComponentProps<typeof UpdateSection>;
  };
  let { settings, dev, onchange, onprovider, autostart, update }: Props = $props();

  // A known update comes first; decided once, so the section never moves under the pointer.
  // svelte-ignore state_referenced_locally
  const updateFirst = !!update?.status.found;

  let startOn = $state(false);
  let startError = $state('');
  onMount(() => {
    autostart?.isEnabled().then((on) => (startOn = on)).catch(console.error);
  });
  async function setStart(box: HTMLInputElement) {
    if (!autostart) return;
    const want = box.checked;
    startError = '';
    try {
      await autostart.set(want);
      startOn = want;
    } catch (e) {
      console.error(e);
      box.checked = startOn;
      startError = "Couldn't change that. Try again.";
    }
  }

  /** Size step names, smallest first (by position in the offered list). */
  const SIZE_LABELS = ['Small', 'Medium', 'Large', 'Larger', 'Largest'];
  const TYPING_SAVE_MS = 400;

  // This window's scaling; the companion works out its own step from the saved size.
  const dpr = window.devicePixelRatio || 1;
  const steps = sizeSteps(dpr);
  const current = $derived(pickStep(settings.size, dpr).phys);

  type NumberKey = 'askIntervalMin' | 'pushesPerDay' | 'devIntervalSec';
  let typingTimer: ReturnType<typeof setTimeout> | undefined;

  /** Commits a number field; empty means null where allowed, else the field is left as it was. */
  function commitNumber(key: NumberKey, input: HTMLInputElement) {
    clearTimeout(typingTimer);
    const text = input.value.trim();
    if (text === '') {
      if (key === 'devIntervalSec') onchange(key, null);
      else input.value = String(settings[key] ?? '');
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) {
      input.value = String(settings[key] ?? '');
      return;
    }
    // Show what will actually be saved (clamped, rounded), even if it equals the old value.
    const v = normalizeSetting(key, n);
    input.value = String(v ?? '');
    onchange(key, v);
  }

  /** Saves a typed number after a pause; the field keeps what was typed until blur or Enter. */
  function saveTyped(key: NumberKey, input: HTMLInputElement) {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      const text = input.value.trim();
      const n = Number(text);
      if (text === '' || !Number.isFinite(n)) return;
      // Only a value saved as typed: a clamped or rounded one would come back into the field
      // through the settings prop mid-typing ("4" on the way to "45" would become "10").
      const v = normalizeSetting(key, n);
      if (v === n) onchange(key, v);
    }, TYPING_SAVE_MS);
  }

  function numberHandlers(key: NumberKey) {
    return {
      oninput: (e: Event) => saveTyped(key, e.currentTarget as HTMLInputElement),
      // blur, not change: `change` doesn't fire again if Enter already committed the same text.
      onblur: (e: FocusEvent) => commitNumber(key, e.currentTarget as HTMLInputElement),
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter') commitNumber(key, e.currentTarget as HTMLInputElement);
      },
    };
  }
</script>

<form class="settings" onsubmit={(e) => e.preventDefault()}>
  {#if update && updateFirst}<UpdateSection {...update} />{/if}
  <label>
    <span>Ask every (minutes)</span>
    <input type="number" min="1" max="60" value={settings.askIntervalMin} {...numberHandlers('askIntervalMin')} />
  </label>
  <label>
    <span>Asks per day</span>
    <input type="number" min="1" max="60" value={settings.pushesPerDay ?? ''} disabled={settings.pushesPerDay === null} {...numberHandlers('pushesPerDay')} />
  </label>
  <label class="check">
    <input
      type="checkbox"
      checked={settings.pushesPerDay === null}
      onchange={(e) => onchange('pushesPerDay', e.currentTarget.checked ? null : DEFAULT_SETTINGS.pushesPerDay)}
    />
    <span>No daily limit</span>
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.alwaysOnTop} onchange={(e) => onchange('alwaysOnTop', e.currentTarget.checked)} />
    <span>Always on top</span>
  </label>
  {#if autostart}
    <label class="check">
      <input type="checkbox" checked={startOn} disabled={!autostart.supported} onchange={(e) => setStart(e.currentTarget)} />
      <span>Start Moyu when Windows starts</span>
    </label>
    {#if !autostart.supported}<p class="note">Release builds only</p>{/if}
    {#if startError}<p class="note error">{startError}</p>{/if}
  {/if}
  <label class="check">
    <input type="checkbox" checked={settings.soundCue} onchange={(e) => onchange('soundCue', e.currentTarget.checked)} />
    <span>Sound when asking</span>
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.boopSound} onchange={(e) => onchange('boopSound', e.currentTarget.checked)} />
    <span>Sound on face click</span>
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.fastExam} onchange={(e) => onchange('fastExam', e.currentTarget.checked)} />
    <span>Short exam (1 s per exercise)</span>
  </label>
  <fieldset>
    <legend>Size</legend>
    {#each steps as s, i (s.phys)}
      <label class="check">
        <input type="radio" name="size" checked={s.phys === current} onchange={() => onchange('size', s.phys / dpr)} />
        <span>{SIZE_LABELS[i] ?? SIZE_LABELS.at(-1)} · {Math.round(s.cssW)} × {Math.round(s.cssH)}</span>
      </label>
    {/each}
  </fieldset>
  <button type="button" class="provider" onclick={onprovider}>Provider…</button>
  {#if update && !updateFirst}<UpdateSection {...update} />{/if}
  {#if dev}
    <label class="check">
      <input type="checkbox" checked={settings.debugTag} onchange={(e) => onchange('debugTag', e.currentTarget.checked)} />
      <span>Dev: show state tag</span>
    </label>
    <div class="row">
      <label for="dev-interval">Dev: ask every (seconds)</label>
      <span>
        <input id="dev-interval" type="number" min="5" max="3600" placeholder="off" value={settings.devIntervalSec ?? ''} {...numberHandlers('devIntervalSec')} />
        <button type="button" aria-label="Turn off dev interval" disabled={settings.devIntervalSec === null} onclick={() => onchange('devIntervalSec', null)}>Off</button>
      </span>
    </div>
  {/if}
</form>

<style>
  .note {
    margin: -4px 0 0 24px;
    font-size: 11.5px;
    opacity: 0.75;
  }
  .note.error {
    color: #b0303a;
    opacity: 1;
  }
  .settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  label.check {
    justify-content: flex-start;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .row button {
    margin-left: 6px;
    font: inherit;
  }
  .provider {
    align-self: flex-start;
    font: inherit;
  }
  input[type='number'] {
    width: 72px;
    font: inherit;
    padding: 3px 6px;
  }
  fieldset {
    display: flex;
    gap: 16px;
    border: 1px solid rgba(43, 33, 64, 0.2);
    border-radius: 8px;
    padding: 6px 10px;
    margin: 0;
  }
</style>
