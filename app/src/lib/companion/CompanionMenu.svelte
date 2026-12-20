<script lang="ts">
  // The menu that opens on a click on the companion.
  import { AUTO_TYPES, type AutoType } from '$lib/topics/schema';

  type Props = {
    queued: number;
    /** "until 14:30" / "until tomorrow" while do-not-disturb is on, else null. */
    dndLabel: string | null;
    dev: boolean;
    /** A milestone item was unlocked since the Wardrobe was last opened. */
    wardrobeDot: boolean;
    /** A newer version, if one is known. */
    update: string | null;
    /** Animation tags from the sprite build (dev Play menu). */
    tags: string[];
    on: {
      help(): void;
      queue(): void;
      topics(): void;
      importTopic(): void;
      createTopic(): void;
      wardrobe(): void;
      dnd(k: 'hour' | 'tomorrow' | 'off'): void;
      /** The update row: opens Settings, where the Install button is. */
      update(): void;
      settings(): void;
      provider(): void;
      hide(): void;
      tryType(t: AutoType): void;
      chimeTest(): void;
      play(tag: string): void;
      momentNow(): void;
      /** Dev: grade tests/fixtures/grading-batch-1.json and compare with the expected table. */
      gradeBatch(): void;
      /** Dev: add 100 points (the page shows the balance). */
      addPoints(): void;
      /** Dev: show the first-launch intro again. */
      replayIntro(): void;
    };
  };
  let { queued, dndLabel, dev, wardrobeDot, update, tags, on }: Props = $props();
  type Sub = 'dnd' | 'dev' | 'types' | 'play';
  let sub = $state<Sub | null>(null);
  const toggle = (s: Sub) => (sub = sub === s ? null : s);
</script>

<div class="menu" role="menu">
  <button role="menuitem" onclick={on.help}>Help me study</button>
  {#if queued > 0}<button role="menuitem" onclick={on.queue}>Queue ({queued})</button>{/if}
  <button role="menuitem" onclick={on.topics}>Topics</button>
  <button role="menuitem" onclick={on.createTopic}>Create topic…</button>
  <button role="menuitem" onclick={on.importTopic}>Import topic…</button>
  <button role="menuitem" onclick={on.wardrobe}>
    Wardrobe{#if wardrobeDot}<span class="dot" aria-label="new items"></span>{/if}
  </button>
  <button role="menuitem" aria-expanded={sub === 'dnd'} onclick={() => toggle('dnd')}>
    {dndLabel ? `Do not disturb · ${dndLabel}` : 'Do not disturb'}
  </button>
  {#if update}<button role="menuitem" onclick={on.update}>Update to {update}…</button>{/if}
  <button role="menuitem" onclick={on.settings}>Settings</button>
  <button role="menuitem" onclick={on.provider}>Provider</button>
  <button role="menuitem" onclick={on.hide}>Hide</button>
  {#if dev}
    <!-- One row, so the dev menu is as short as the release one (it fits the window at x3). -->
    <button role="menuitem" aria-expanded={sub !== null && sub !== 'dnd'} onclick={() => (sub = sub && sub !== 'dnd' ? null : 'dev')}>
      Dev ▸
    </button>
  {/if}
</div>
{#if sub === 'dnd'}
  <div class="menu sub" role="menu">
    <button role="menuitem" onclick={() => on.dnd('hour')}>For 1 hour</button>
    <button role="menuitem" onclick={() => on.dnd('tomorrow')}>Until tomorrow</button>
    {#if dndLabel}<button role="menuitem" onclick={() => on.dnd('off')}>Turn off</button>{/if}
  </div>
{:else if sub === 'dev' && dev}
  <div class="menu sub" role="menu">
    <button role="menuitem" onclick={() => (sub = 'types')}>Try a type ▸</button>
    <button role="menuitem" onclick={on.chimeTest}>Hide + chime in 5 s</button>
    <button role="menuitem" onclick={() => (sub = 'play')}>Play ▸</button>
    <button role="menuitem" onclick={on.gradeBatch}>Grade test batch</button>
    <button role="menuitem" onclick={on.addPoints}>Add 100 ★</button>
    <button role="menuitem" onclick={on.replayIntro}>Replay first launch</button>
  </div>
{:else if sub === 'types' && dev}
  <div class="menu sub types" role="menu">
    {#each AUTO_TYPES as t (t)}
      <button role="menuitem" onclick={() => on.tryType(t as AutoType)}>{t}</button>
    {/each}
  </div>
{:else if sub === 'play' && dev}
  <div class="menu sub types" role="menu">
    <button role="menuitem" onclick={on.momentNow}>Moment now</button>
    {#each tags as t (t)}
      <button role="menuitem" onclick={() => on.play(t)}>{t}</button>
    {/each}
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    left: 12px;
    top: 8px;
    display: flex;
    flex-direction: column;
    min-width: 120px;
    padding: 4px;
    border-radius: 10px;
    background: white;
    box-shadow: 0 2px 10px rgba(43, 33, 64, 0.25);
    cursor: default;
    z-index: 2;
    /* Never taller than the window: scroll instead (large fonts, a Queue row). */
    max-height: calc(100vh - 16px);
    overflow-y: auto;
  }
  .menu button {
    border: none;
    background: transparent;
    text-align: left;
    padding: 4px 10px;
    border-radius: 6px;
    font: inherit;
    color: inherit;
    cursor: pointer;
    white-space: nowrap;
  }
  .menu button:hover,
  .menu button:focus-visible {
    background: rgba(43, 33, 64, 0.08);
  }
  .dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-left: 6px;
    border-radius: 50%;
    background: #e0565b;
    vertical-align: middle;
  }
  .menu.sub {
    left: auto;
    right: 12px;
    top: 40px;
    max-height: calc(100vh - 48px);
  }
  .menu.types {
    max-height: 170px;
    overflow: auto;
  }
</style>
