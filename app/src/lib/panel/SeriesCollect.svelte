<script lang="ts">
  // The parts of a series being collected: one row per part, then the paste box for
  // the next one. "Fix…" shows one part's problems and its fix prompt.
  import { partStates, seriesTitle, type SeriesDraft } from '$lib/topics/series';
  import { formatIssue } from '$lib/topics/validate';

  let {
    draft, notes, ask, resend, single, fixing, copied,
    onpaste, onopen, ondiscard, oncopy, onfix, onreplace, onkeep, ondiscardseries, onpreview,
  }: {
    draft: SeriesDraft;
    notes: string[];
    ask: { part: number } | null;
    resend: { part: number; prompt: string } | null;
    /** A single topic was pasted: ask before discarding the series. */
    single: boolean;
    fixing: number | null;
    copied: boolean;
    onpaste: () => void;
    onopen: () => void;
    ondiscard: () => void;
    oncopy: (text: string) => void;
    onfix: (part: number | null) => void;
    onreplace: () => void;
    onkeep: () => void;
    ondiscardseries: () => void;
    /** Every part is good: back to the series preview. */
    onpreview: () => void;
  } = $props();

  const states = $derived(partStates(draft));
  const title = $derived(seriesTitle(states.flatMap((s) => (s.status === 'waiting' || !s.title ? [] : [s.title]))));
  const next = $derived(states.find((s) => s.status !== 'ok'));
  const fixed = $derived(fixing === null ? null : states.find((s) => s.part === fixing && s.status === 'problems') ?? null);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  /** Discard was pressed: ask first. */
  let confirmDiscard = $state(false);
  // A new paste changes the draft: the question no longer applies.
  $effect(() => {
    void draft;
    confirmDiscard = false;
  });
</script>

{#if fixed && fixed.status === 'problems'}
  <div>
    <b>Part {fixed.part}: {fixed.title}</b>
    <p class="error">{plural(fixed.errors.length, 'problem')}. The AI chat can fix {fixed.errors.length === 1 ? 'it' : 'them'}.</p>
  </div>
  <ul class="errors">
    {#each fixed.errors as e, i (i)}<li>{formatIssue(e)}</li>{/each}
  </ul>
  <ol class="card small">
    <li>Copy the fix request.</li>
    <li>Paste it into the same chat and send.</li>
    <li>Go back to the series and paste the new answer.</li>
  </ol>
  <div class="tools">
    <button type="button" class="primary" onclick={() => oncopy(fixed.fixPrompt)}>{copied ? 'Copied' : 'Copy fix request'}</button>
    <button type="button" onclick={() => onfix(null)}>Back to series</button>
  </div>
{:else}
  <div class="card">
    <b>Series: {title}</b> <span class="muted">· {plural(draft.of, 'part')}</span>
    <ul class="parts">
      {#each states as s (s.part)}
        <li>
          {#if s.status === 'ok'}
            <span class="ok">✓</span><span class="grow">Part {s.part} · {s.title}</span><span class="muted">{s.topic.exercises.length} ex.</span>
          {:else if s.status === 'problems'}
            <span class="error">✗</span><span class="grow">Part {s.part} · {s.title}</span><span class="error">{plural(s.errors.length, 'problem')}</span>
            <button type="button" class="small-btn" onclick={() => onfix(s.part)}>Fix…</button>
          {:else if s.status === 'arriving'}
            <span class="muted">…</span><span class="grow">Part {s.part} · {s.title}</span><span class="muted">answer {s.replies} received</span>
          {:else}
            <span class="muted">○</span><span class="grow muted">Part {s.part}</span><span class="muted">waiting</span>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
  {#each notes as n, i (i)}<p class="error">{n}</p>{/each}
  {#if ask}
    <div class="card">
      <p class="flat">You already have part {ask.part}. Replace it with this one?</p>
      <div class="tools spaced">
        <button type="button" class="primary" onclick={onreplace}>Replace part {ask.part}</button>
        <button type="button" onclick={onkeep}>Keep the old one</button>
      </div>
    </div>
  {:else if single}
    <div class="card">
      <p class="flat">This is a single topic, not a part of “{title}”.</p>
      <div class="tools spaced">
        <button type="button" class="primary" onclick={ondiscardseries}>Discard series</button>
        <button type="button" onclick={onkeep}>Keep collecting</button>
      </div>
    </div>
  {:else}
    {#if resend}
      {@const prompt = resend.prompt}
      <p class="error">Part {resend.part} couldn't be read (cut off or broken). Ask for it again:</p>
      <div class="tools"><button type="button" onclick={() => oncopy(prompt)}>{copied ? 'Copied' : 'Copy fix request'}</button></div>
    {/if}
    {#if !next}
      <div class="tools"><button type="button" class="primary" onclick={onpreview}>Preview series</button></div>
    {:else}
      <p class="small">
        {#if next.status === 'arriving'}Type <b>next</b> in the chat and paste the rest of part {next.part} here.
        {:else}Type <b>next</b> in the chat and paste part {next.part} here.{/if}
      </p>
    {/if}
    <div class="drop">
      <p>Paste {next ? `part ${next.part}` : 'a part'}</p>
      <div class="tools">
        <button type="button" class="primary" onclick={onpaste}>Paste from clipboard</button>
        <button type="button" onclick={onopen}>Open file…</button>
      </div>
    </div>
  {/if}
  {#if confirmDiscard}
    <div class="tools">
      <span class="grow">Discard the parts so far?</span>
      <button type="button" class="primary" onclick={ondiscard}>Yes</button>
      <button type="button" onclick={() => (confirmDiscard = false)}>Cancel</button>
    </div>
  {:else}
    <div class="tools">
      <span class="grow muted">Kept if you close the panel.</span>
      <button type="button" onclick={() => (confirmDiscard = true)}>Discard</button>
    </div>
  {/if}
{/if}

<style>
  .card {
    padding: 10px 12px;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.12);
  }
  ol.card {
    margin: 0;
    padding-left: 30px;
  }
  .parts {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    font-size: 12px;
  }
  .parts li {
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 3px 0;
    border-top: 1px solid rgba(43, 33, 64, 0.07);
  }
  .parts li:first-child {
    border-top: none;
  }
  .drop {
    flex: 1;
    min-height: 110px;
    border: 2px dashed rgba(107, 79, 179, 0.45);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    text-align: center;
    padding: 12px;
    background: white;
  }
  .drop p,
  .flat {
    margin: 0;
  }
  .tools {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .spaced {
    margin-top: 8px;
  }
  .grow {
    flex: 1;
  }
  p {
    margin: 4px 0 0;
  }
  button {
    padding: 5px 12px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  button.small-btn {
    padding: 2px 8px;
    font-size: 12px;
  }
  button.primary {
    background: #6b4fb3;
    color: white;
  }
  .muted {
    font-size: 12px;
    opacity: 0.7;
  }
  .small {
    font-size: 12px;
  }
  .ok {
    color: #2f7a3a;
    font-weight: 600;
  }
  .error {
    margin: 0;
    color: #b0303a;
    font-size: 12px;
  }
  .errors {
    margin: 0;
    padding-left: 18px;
    color: #b0303a;
    font-size: 12px;
  }
</style>
