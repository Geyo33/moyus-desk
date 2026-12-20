<script lang="ts">
  // One topic in the library: a single topic's card body, or a part inside a series card.
  import type { LibraryAction } from '$lib/panel/protocol';
  import type { LibraryRow } from '$lib/topics/library';
  import CardMenu from './CardMenu.svelte';
  import Icon from './Icon.svelte';

  type Confirm = { source: string; what: 'reset' | 'remove' } | null;
  let {
    row, headingId, heading, confirming, setConfirm, send, menuOpen, setMenu,
  }: {
    row: LibraryRow;
    headingId: string;
    /** The title line: the topic title, or "K · part title" inside a series. */
    heading: string;
    confirming: Confirm;
    setConfirm: (c: Confirm) => void;
    send: (a: LibraryAction) => void;
    /** This row's ⋯ menu is the one open in the library. */
    menuOpen: boolean;
    setMenu: (source: string | null) => void;
  } = $props();

  const STATUS: Record<LibraryRow['status'], string> = {
    new: 'New',
    in_progress: 'In progress',
    retake: 'Retake',
    completed: 'Completed',
  };
  /** Parts of a series are shared through their card. */
  const shareable = $derived(row.canShare && row.part === null);
  /** The ⋯ menu: rare actions, each asking to confirm in the card. */
  const menuItems = $derived([
    ...(row.canReset ? [{ label: 'Reset progress…', onpick: () => setConfirm({ source: row.source, what: 'reset' }) }] : []),
    ...(row.canRemove ? [{ label: 'Remove from library…', danger: true, onpick: () => setConfirm({ source: row.source, what: 'remove' }) }] : []),
  ]);
  // A menu whose items all went away closes, so it can't reopen by itself later.
  $effect(() => {
    if (menuOpen && menuItems.length === 0) setMenu(null);
  });
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
</script>

<div class="head">
  <h3 id={headingId} class:dim={!!row.locked}>{heading}</h3>
  {#if row.active}<span class="tag">Active</span>{/if}
  {#if shareable}
    <button type="button" class="icon" aria-label="Share…" title="Share…" onclick={() => send({ kind: 'share', source: row.source })}><Icon name="share" /></button>
  {/if}
  <CardMenu items={menuItems} open={menuOpen} ontoggle={() => setMenu(menuOpen ? null : row.source)} onclose={() => setMenu(null)} />
</div>
{#if row.locked}
  <p class="lock">{row.locked}</p>
{:else}
  <p class="meta">
    <span>{STATUS[row.status]}</span>
    {#if row.openCount > 0}
      · <span>{row.autoCount} auto · {row.openCount} open</span>
    {:else if row.autoCount > 0}
      · <span>{plural(row.autoCount, 'exercise')}</span>
    {/if}
    {#if row.offline}· <span>Works offline</span>{/if}
    {#if row.kind === 'builtin'}· <span>Built-in</span>{/if}
  </p>
{/if}
{#if row.openLeftOut > 0 && row.autoCount > 0}
  <p class="banner">
    {plural(row.openLeftOut, 'open exercise')} {row.openLeftOut === 1 ? 'is' : 'are'} left out until a provider is connected.
    <button type="button" class="inline" onclick={() => send({ kind: 'provider' })}>Connect a provider</button>
  </p>
{/if}
{#if row.waiting}
  <p class="waiting">
    <strong>Waiting for results.</strong> <span>{row.waiting}</span>
    {#if row.canRetry}<button type="button" class="inline" onclick={() => send({ kind: 'retry', source: row.source })}>Retry now</button>{/if}
    {#if row.waitingNeedsProvider}<button type="button" class="inline" onclick={() => send({ kind: 'provider' })}>Provider…</button>{/if}
  </p>
{/if}
{#if row.reason && !row.locked}
  <p class="banner">
    {row.reason}
    {#if row.openLeftOut > 0 && row.autoCount === 0}
      <button type="button" class="inline" onclick={() => send({ kind: 'provider' })}>Connect a provider</button>
    {/if}
  </p>
{/if}
{#if row.note}<p class="note">{row.note}</p>{/if}
{#if row.errors.length}
  <ul class="errors">
    {#each row.errors as err, k (k)}<li>{err}</li>{/each}
    {#if row.moreErrors}<li>and {row.moreErrors} more</li>{/if}
  </ul>
{/if}
{#if row.warnings.length}
  <details class="warnings">
    <summary>{plural(row.warnings.length, 'warning')}</summary>
    <ul>{#each row.warnings as w, k (k)}<li>{w}</li>{/each}</ul>
  </details>
{/if}
{#if confirming?.source === row.source && confirming.what === 'reset' && row.canReset}
  <div class="actions confirm">
    <span>Reset progress? Answers in this round are lost.</span>
    <button type="button" class="study" onclick={() => send({ kind: 'reset', source: row.source })}>Yes</button>
    <button type="button" onclick={() => setConfirm(null)}>Cancel</button>
  </div>
{:else if confirming?.source === row.source && confirming.what === 'remove' && row.canRemove}
  <div class="actions confirm">
    <span>Remove from library? Its progress and results are deleted. Points you earned stay.</span>
    <button type="button" class="study" onclick={() => send({ kind: 'remove', source: row.source })}>Yes</button>
    <button type="button" onclick={() => setConfirm(null)}>Cancel</button>
  </div>
{:else if row.canStudy || row.canUnload || row.results !== 'none'}
  <div class="actions">
    {#if row.canStudy}
      <button type="button" class="study" onclick={() => send({ kind: 'study', source: row.source })}>{row.studyLabel}</button>
    {/if}
    {#if row.results !== 'none'}
      <button type="button" onclick={() => send({ kind: 'results', source: row.source })}>
        {row.results === 'new' ? 'Results (new)' : 'Results'}
      </button>
    {/if}
    {#if row.canUnload}
      <button type="button" onclick={() => send({ kind: 'unload' })}>Unload</button>
    {/if}
  </div>
{/if}

<style>
  button {
    padding: 5px 12px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .icon {
    width: 26px;
    height: 26px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 7px;
    background: transparent;
    color: #2b2140;
  }
  .icon:hover,
  .icon:focus-visible {
    background: rgba(43, 33, 64, 0.08);
    color: #6b4fb3;
  }
  h3 {
    flex: 1;
    /* Lets a long title wrap instead of pushing the buttons out. */
    min-width: 0;
    margin: 0;
    font-size: 14px;
  }
  h3.dim {
    opacity: 0.6;
  }
  .tag {
    padding: 1px 7px;
    border-radius: 6px;
    background: #6b4fb3;
    color: white;
    font-size: 11px;
  }
  p {
    margin: 4px 0 0;
  }
  .meta {
    font-size: 12px;
    opacity: 0.75;
  }
  .lock {
    font-size: 12px;
    font-style: italic;
    opacity: 0.75;
  }
  .banner,
  .note,
  .waiting {
    font-size: 12px;
  }
  .waiting span {
    color: #8a5a00;
  }
  .inline {
    margin-left: 4px;
    padding: 2px 8px;
    font-size: 12px;
  }
  .note {
    font-style: italic;
  }
  .errors {
    margin: 6px 0 0;
    padding-left: 18px;
    color: #b0303a;
    font-size: 12px;
  }
  .warnings {
    margin-top: 6px;
    font-size: 12px;
  }
  .warnings ul {
    margin: 4px 0 0;
    padding-left: 18px;
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .confirm {
    flex-wrap: wrap;
    align-items: center;
    font-size: 12px;
  }
  .confirm span {
    flex-basis: 100%;
  }
  .study {
    background: #6b4fb3;
    color: white;
  }
</style>
