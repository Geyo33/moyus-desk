<script lang="ts">
  // Topic library: built-in samples, topics folder files, saved topics whose file is gone, and
  // series as one card each: a track, then every part with its own buttons.
  import type { LibraryAction } from '$lib/panel/protocol';
  import type { LibraryEntry, TrackChip } from '$lib/topics/library';
  import Icon from './Icon.svelte';
  import TopicRow from './TopicRow.svelte';

  let {
    entries, draft = null, message, tone = 'error', onaction,
  }: {
    entries: LibraryEntry[];
    draft?: { have: number; of: number } | null;
    message?: string;
    /** `info` for good news (Shared: …), shown in the normal text colour. */
    tone?: 'info' | 'error';
    onaction: (a: LibraryAction) => void;
  } = $props();

  /** The row asking to confirm a Reset or a Remove, if any. */
  let confirming: { source: string; what: 'reset' | 'remove' } | null = $state(null);
  /** The source of the row whose ⋯ menu is open; one at a time in the library. */
  let menu: string | null = $state(null);
  const setMenu = (s: string | null) => (menu = s);
  const setConfirm = (c: typeof confirming) => {
    menu = null;
    confirming = c;
  };
  /** Every action closes an open confirm and menu first. */
  function send(a: LibraryAction) {
    confirming = null;
    menu = null;
    onaction(a);
  }
  const CHIP: Record<TrackChip['state'], (n: number) => string> = {
    done: (n) => `${n} ✓`,
    current: (n) => `${n} · in progress`,
    open: (n) => `${n}`,
    locked: (n) => `${n} 🔒`,
    missing: (n) => `${n} · missing`,
  };
</script>

<section class="library">
  <div class="tools">
    <button type="button" onclick={() => send({ kind: 'create' })}>Create topic…</button>
    <button type="button" onclick={() => send({ kind: 'import' })}>Import topic…</button>
    <button type="button" onclick={() => send({ kind: 'rescan' })}>Rescan</button>
    <button type="button" onclick={() => send({ kind: 'open-folder' })}>Open folder</button>
  </div>
  {#if draft}
    <div class="tools">
      <button type="button" class="study" onclick={() => send({ kind: 'import' })}>Resume import ({draft.have} of {draft.of})</button>
    </div>
  {/if}
  {#if message}<p class="message" class:error={tone === 'error'}>{message}</p>{/if}

  {#each entries as e, i (e.kind === 'series' ? `series:${e.id}` : e.row.source)}
    {#if e.kind === 'topic'}
      <article aria-labelledby="row-{i}" class:active={e.row.active}>
        <TopicRow row={e.row} headingId="row-{i}" heading={e.row.title} {confirming} {setConfirm} {send} menuOpen={menu === e.row.source} {setMenu} />
      </article>
    {:else}
      <article aria-labelledby="series-{i}" class:active={e.active} class="series">
        <div class="head">
          <h3 id="series-{i}">{e.title}</h3>
          <span class="stag">Series · {e.of}</span>
          {#if e.active}<span class="tag">Active</span>{/if}
          {#if e.canShare}<button type="button" class="icon" aria-label="Share…" title="Share…" onclick={() => send({ kind: 'share-series', id: e.id })}><Icon name="share" /></button>{/if}
        </div>
        <div class="track">
          {#each e.track as c (c.part)}<span class={c.state}>{CHIP[c.state](c.part)}</span>{/each}
        </div>
        {#each e.parts as p, k (p.kind === 'part' ? p.row.source : `missing:${p.part}`)}
          {#if p.kind === 'part'}
            <div class="sub" class:active={p.row.active}>
              <TopicRow row={p.row} headingId="row-{i}-{k}" heading="{p.row.part} · {p.row.title}" {confirming} {setConfirm} {send} menuOpen={menu === p.row.source} {setMenu} />
            </div>
          {:else}
            <div class="sub"><p class="missing">Part {p.part} missing</p></div>
          {/if}
        {/each}
      </article>
    {/if}
  {/each}
</section>

<style>
  .library {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  /* A narrow panel moves whole buttons to a second row instead of breaking "Rescan" mid-word. */
  .tools button {
    white-space: nowrap;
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
  .study {
    background: #6b4fb3;
    color: white;
  }
  .message {
    margin: 0;
  }
  .message.error {
    color: #b0303a;
  }
  article {
    padding: 10px 12px;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.12);
  }
  article.active {
    box-shadow: inset 0 0 0 2px #6b4fb3;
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
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  h3 {
    flex: 1;
    /* Lets a long title wrap instead of pushing the buttons out. */
    min-width: 0;
    margin: 0;
    font-size: 14px;
  }
  .tag,
  .stag {
    padding: 1px 7px;
    border-radius: 6px;
    font-size: 11px;
  }
  .tag {
    background: #6b4fb3;
    color: white;
  }
  .stag {
    background: #efe9fa;
    color: #6b4fb3;
  }
  .track {
    display: flex;
    gap: 4px;
    margin-top: 6px;
    font-size: 11px;
  }
  .track span {
    flex: 1;
    text-align: center;
    padding: 2px 0;
    border-radius: 6px;
    background: rgba(43, 33, 64, 0.08);
  }
  .track .done {
    background: #d8f0dc;
    color: #2f7a3a;
  }
  .track .current {
    background: #6b4fb3;
    color: white;
  }
  .track .locked,
  .track .missing {
    opacity: 0.55;
  }
  .sub {
    margin-top: 6px;
    padding: 6px 8px;
    border-radius: 8px;
    background: #faf8fe;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.08);
  }
  .sub.active {
    box-shadow: inset 0 0 0 2px #6b4fb3;
  }
  .missing {
    margin: 0;
    font-size: 12px;
    font-style: italic;
    opacity: 0.75;
  }
</style>
