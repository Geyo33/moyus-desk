<script lang="ts">
  // One exercise: lesson title, prompt, the answer control, Submit / Later / Skip.
  // Enter submits (unless a button has focus), Esc closes; with an answer given, Esc asks first.
  // No right/wrong is ever shown here.
  import { tick } from 'svelte';
  import type { Answer, ExercisePayload } from '$lib/study/present';
  import type { ExerciseAction } from '$lib/panel/protocol';
  import { accentsFor } from '$lib/topics/accents';
  import AccentRow from './AccentRow.svelte';
  import Cloze from './Cloze.svelte';
  import Matching from './Matching.svelte';
  import Mcq from './Mcq.svelte';
  import OpenAnswer from './OpenAnswer.svelte';
  import Ordering from './Ordering.svelte';
  import TextAnswer from './TextAnswer.svelte';
  import TrueFalse from './TrueFalse.svelte';

  let { payload, onaction }: { payload: ExercisePayload; onaction: (a: ExerciseAction) => void } = $props();
  const ex = $derived(payload.exercise);
  const letters = $derived(ex.type === 'short_text' || ex.type === 'cloze' || ex.type === 'open' ? accentsFor(payload.targetLanguage) : []);
  const leftOut = $derived(payload.openLeftOut ?? 0);

  let answer = $state<Answer | null>(null);
  let sent = false;
  let lastInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  /** Esc was pressed with an answer given: the footer asks before closing. */
  let asking = $state(false);
  /** Where focus was when Esc asked; Keep puts it back. */
  let focusBefore: HTMLElement | null = null;
  let keepBtn = $state<HTMLButtonElement | null>(null);

  const onanswer = (a: Answer | null) => (answer = a);

  function send(a: ExerciseAction) {
    if (sent) return;
    sent = true;
    onaction(a);
  }

  function submit() {
    if (answer) send({ kind: 'submit', answer: $state.snapshot(answer) as Answer });
  }

  function onkeydown(e: KeyboardEvent) {
    // Enter / Esc that confirm or cancel an IME conversion (Chinese, Japanese, Korean) belong to the IME.
    if (e.isComposing || e.keyCode === 229) return;
    const t = e.target;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (answer && !asking) void ask();
      else send({ kind: 'close' });
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      // Ctrl+Enter submits from anywhere, the open answer's text box included.
      e.preventDefault();
      submit();
    } else if (e.key === 'Enter' && t instanceof HTMLElement && t.dataset.select !== undefined) {
      // A choice button (true/false): Enter picks it and submits, instead of only picking again.
      e.preventDefault();
      t.click();
      submit();
    } else if (e.key === 'Enter' && !(t instanceof HTMLButtonElement) && !(t instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      submit();
    }
  }

  async function ask() {
    focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    asking = true;
    await tick();
    keepBtn?.focus();
  }

  async function keep() {
    asking = false;
    await tick();
    // Submit / Later / Skip were replaced by the question: back to the answer field instead.
    const back = focusBefore?.isConnected ? focusBefore : lastInput;
    back?.focus();
  }

  function onfocusin(e: FocusEvent) {
    if ((e.target instanceof HTMLInputElement && e.target.type === 'text') || e.target instanceof HTMLTextAreaElement) lastInput = e.target;
  }
</script>

<svelte:window {onkeydown} />

<section class="exercise" {onfocusin}>
  <header>
    <span class="lesson">{payload.lessonTitle}</span>
    {#if payload.mode === 'dev'}<span class="dev">dev: not saved</span>{/if}
  </header>

  {#if ex.type !== 'cloze'}<p class="prompt">{ex.prompt}</p>{/if}

  <div class="control">
    {#if ex.type === 'mcq'}
      <Mcq exercise={ex} {onanswer} />
    {:else if ex.type === 'true_false'}
      <TrueFalse {onanswer} />
    {:else if ex.type === 'numeric'}
      <TextAnswer unit={ex.unit} numeric {onanswer} />
    {:else if ex.type === 'short_text'}
      <TextAnswer {onanswer} />
    {:else if ex.type === 'cloze'}
      <Cloze exercise={ex} {onanswer} />
    {:else if ex.type === 'ordering'}
      <Ordering exercise={ex} {onanswer} />
    {:else if ex.type === 'matching'}
      <Matching exercise={ex} {onanswer} />
    {:else if ex.type === 'open'}
      <OpenAnswer maxWords={ex.maxWords} maxChars={ex.maxChars} {onanswer} />
    {/if}
    {#if letters.length}<AccentRow {letters} target={() => lastInput} />{/if}
  </div>

  {#if leftOut > 0}
    <p class="banner">
      {leftOut} open exercise{leftOut === 1 ? ' is' : 's are'} left out until a provider is connected.
      <button type="button" onclick={() => send({ kind: 'provider' })}>Connect a provider</button>
    </p>
  {/if}

  {#if asking}
    <footer class="ask">
      <span>Close and lose your answer?</span>
      <button type="button" onclick={() => send({ kind: 'close' })}>Close</button>
      <button type="button" class="primary" bind:this={keepBtn} onclick={keep}>Keep</button>
    </footer>
  {:else}
    <footer>
      <button type="button" class="primary" disabled={!answer} onclick={submit}>Submit</button>
      <button type="button" onclick={() => send({ kind: 'later' })}>Later</button>
      <button type="button" onclick={() => send({ kind: 'skip' })}>Skip</button>
    </footer>
  {/if}
</section>

<style>
  .exercise {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  header {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    opacity: 0.7;
  }
  .dev {
    color: #b0303a;
  }
  .prompt {
    margin: 0;
    font-size: 15px;
    white-space: pre-wrap;
  }
  .banner {
    margin: 0;
    font-size: 12px;
  }
  .banner button {
    margin-left: 4px;
    padding: 3px 10px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  footer {
    display: flex;
    gap: 8px;
    margin-top: 4px;
  }
  .ask {
    align-items: center;
  }
  footer button {
    padding: 7px 14px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  footer .primary {
    background: #6b4fb3;
    color: white;
  }
  footer .primary:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
