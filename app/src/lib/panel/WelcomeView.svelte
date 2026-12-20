<script lang="ts">
  // First launch, in the panel: 1 pick a topic, 2 AI grading (optional), 3 preferences. The
  // companion window keeps the state (step, selection) and sends it back after every action.
  import type { AutostartApi } from '$lib/autostart';
  import type { WelcomeAction, WelcomePayload } from '$lib/panel/protocol';
  import { normalizeSetting } from '$lib/settings';

  type Props = { payload: WelcomePayload; autostart: AutostartApi; onaction: (a: WelcomeAction) => void };
  let { payload, autostart, onaction }: Props = $props();

  // Step 3's fields stay here until Start studying (nothing is saved before).
  let startOn = $state(false);
  // A number field binds a number (null when empty).
  // svelte-ignore state_referenced_locally
  let interval = $state<number | null>(payload.askIntervalMin);
  // svelte-ignore state_referenced_locally
  let weekly = $state(payload.updates.weekly);
  let busy = $state(false);

  async function start() {
    if (busy) return;
    busy = true;
    try {
      if (startOn && autostart.supported) await autostart.set(true).catch(console.error);
      const n = typeof interval === 'number' && Number.isFinite(interval) ? interval : payload.askIntervalMin;
      onaction({ kind: 'start', askIntervalMin: normalizeSetting('askIntervalMin', n), weeklyUpdates: weekly });
    } finally {
      busy = false;
    }
  }
</script>

<section class="welcome">
  <p class="dots" aria-label="Step {payload.step} of 3">
    {#each [1, 2, 3] as n (n)}<span class:on={n <= payload.step}>●</span>{/each}
  </p>

  {#if payload.step === 1}
    <h1>A first topic</h1>
    <div class="cards" role="radiogroup" aria-label="Topics">
      {#each payload.cards as c (c.source)}
        <label class="card" class:sel={payload.selected === c.source}>
          <input type="radio" name="topic" checked={payload.selected === c.source} onchange={() => onaction({ kind: 'select', source: c.source })} />
          <span class="text">
            <b>{c.title}</b>
            <small>{c.note}</small>
          </span>
        </label>
      {/each}
    </div>
    <p class="links">
      <button type="button" class="link" onclick={() => onaction({ kind: 'create' })}>Make my own with an AI chat…</button>
      <button type="button" class="link" onclick={() => onaction({ kind: 'import' })}>Import a file…</button>
    </p>
    {#if payload.message}<p class="error">{payload.message}</p>{/if}
    <div class="foot">
      <button type="button" class="primary" disabled={!payload.selected} onclick={() => onaction({ kind: 'next' })}>Next</button>
    </div>
  {:else if payload.step === 2}
    <h1>AI grading (optional)</h1>
    <p>Most exercises are checked by Moyu alone. Written answers need an AI to grade them.</p>
    <p class="muted">The AI service gets the exercise texts and your answers, nothing about you. You can set this up later in Settings.</p>
    {#if payload.hasProvider}<p class="ok">✓ AI grading is connected.</p>{/if}
    <div class="stack">
      <button type="button" onclick={() => onaction({ kind: 'provider' })}>Sign in with ChatGPT</button>
      <button type="button" onclick={() => onaction({ kind: 'provider' })}>Use an API key…</button>
    </div>
    <div class="foot">
      <button type="button" onclick={() => onaction({ kind: 'back' })}>Back</button>
      <button type="button" class="primary" onclick={() => onaction({ kind: 'next' })}>{payload.hasProvider ? 'Next' : 'Skip for now'}</button>
    </div>
  {:else}
    <h1>Preferences</h1>
    <label class="check">
      <input type="checkbox" bind:checked={startOn} disabled={!autostart.supported} />
      <span>Start Moyu when Windows starts</span>
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={weekly} disabled={!payload.updates.supported} />
      <span>Check for updates every week</span>
    </label>
    {#if !autostart.supported}<p class="muted note">Release builds only</p>{/if}
    <label class="check">
      <span>Ask for help every</span>
      <input class="num" type="number" min="1" max="60" bind:value={interval} />
      <span>min</span>
    </label>
    <p class="muted">Change these any time in Settings.</p>
    <div class="foot">
      <button type="button" onclick={() => onaction({ kind: 'back' })}>Back</button>
      <button type="button" class="primary" disabled={busy} onclick={start}>Start studying</button>
    </div>
  {/if}
</section>

<style>
  .welcome {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  .dots {
    margin: 0 0 4px;
    text-align: center;
    font-size: 10px;
    letter-spacing: 4px;
    color: rgba(43, 33, 64, 0.25);
  }
  .dots .on {
    color: #6d5bd0;
  }
  h1 {
    font-size: 16px;
    margin: 0 0 10px;
  }
  p {
    margin: 0 0 8px;
  }
  .cards {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .card {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    background: white;
    border: 1px solid #e4def3;
    border-radius: 8px;
    padding: 6px 9px;
    cursor: pointer;
  }
  .card.sel {
    border-color: #6d5bd0;
    box-shadow: 0 0 0 1px #6d5bd0;
  }
  .card input {
    margin: 3px 0 0;
    accent-color: #6d5bd0;
  }
  .text {
    display: flex;
    flex-direction: column;
  }
  .text b {
    font-size: 12.5px;
  }
  .text small {
    font-size: 11px;
    opacity: 0.7;
  }
  .links {
    display: flex;
    gap: 12px;
    margin: 6px 0 0;
  }
  .link {
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 12px;
    color: #6d5bd0;
    text-decoration: underline;
    cursor: pointer;
  }
  .muted {
    font-size: 11.5px;
    opacity: 0.75;
  }
  .note {
    margin: -2px 0 6px 24px;
  }
  .ok {
    color: #2e7d4f;
  }
  .error {
    color: #b0303a;
    margin-top: 6px;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .check {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 0 0 8px;
  }
  .num {
    width: 46px;
    font: inherit;
  }
  .foot {
    display: flex;
    gap: 6px;
    margin-top: auto;
    padding-top: 12px;
  }
  .foot button {
    flex: 1;
  }
  button:not(.link) {
    border: none;
    border-radius: 8px;
    padding: 6px 8px;
    font: inherit;
    color: inherit;
    background: rgba(43, 33, 64, 0.08);
    cursor: pointer;
  }
  button:not(.link):hover:not(:disabled) {
    background: rgba(43, 33, 64, 0.16);
  }
  .primary {
    background: #6d5bd0 !important;
    color: white !important;
  }
  .primary:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
