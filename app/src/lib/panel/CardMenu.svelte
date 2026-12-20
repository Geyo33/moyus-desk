<script lang="ts">
  // The ⋯ button at the top right of a library card and its small menu of rare actions.
  // The parent owns `open` so only one menu is open in the library at a time.
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';

  type Item = { label: string; danger?: boolean; onpick: () => void };
  let { items, open, ontoggle, onclose }: {
    items: Item[];
    open: boolean;
    ontoggle: () => void;
    onclose: () => void;
  } = $props();

  const popupId = `card-menu-${Math.random().toString(36).slice(2, 9)}`;
  let root: HTMLDivElement | undefined = $state();
  let btn: HTMLButtonElement | undefined = $state();
  let popup: HTMLDivElement | undefined = $state();
  /** Opens upward when there's no room below in the panel. */
  let up = $state(false);

  $effect(() => {
    if (!open) return;
    void tick().then(() => {
      if (!btn || !popup) return;
      up = btn.getBoundingClientRect().bottom + 4 + popup.offsetHeight > window.innerHeight;
      popup.querySelector('button')?.focus();
    });
  });

  function onpointerdown(e: PointerEvent) {
    if (open && root && !root.contains(e.target as Node)) onclose();
  }
  /** Tabbing out of the menu closes it, so it can't cover the controls focus moved to. */
  function onfocusout(e: FocusEvent) {
    const to = e.relatedTarget as Node | null;
    if (open && to && root && !root.contains(to)) onclose();
  }
  function onkeydown(e: KeyboardEvent) {
    if (!open || e.key !== 'Escape') return;
    onclose();
    btn?.focus();
  }
</script>

<svelte:window {onpointerdown} {onkeydown} />

{#if items.length}
  <div class="card-menu" bind:this={root} {onfocusout}>
    <button
      type="button" class="icon" bind:this={btn} aria-label="More actions" title="More actions"
      aria-expanded={open} aria-controls={popupId} onclick={ontoggle}
    ><Icon name="more" /></button>
    {#if open}
      <div class="menu" class:up id={popupId} role="group" aria-label="More actions" bind:this={popup}>
        {#each items as item (item.label)}
          <button type="button" class:danger={item.danger} onclick={item.onpick}>{item.label}</button>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .card-menu {
    position: relative;
    display: inline-flex;
  }
  .icon {
    width: 26px;
    height: 26px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: #2b2140;
    cursor: pointer;
  }
  .icon:hover,
  .icon:focus-visible,
  .icon[aria-expanded='true'] {
    background: rgba(43, 33, 64, 0.08);
    color: #6b4fb3;
  }
  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 5;
    min-width: 150px;
    padding: 4px;
    display: flex;
    flex-direction: column;
    border-radius: 8px;
    background: white;
    box-shadow: 0 4px 16px rgba(43, 33, 64, 0.22);
  }
  .menu.up {
    top: auto;
    bottom: calc(100% + 4px);
  }
  .menu button {
    padding: 6px 10px;
    border: none;
    border-radius: 6px;
    background: transparent;
    font: inherit;
    font-size: 12px;
    color: inherit;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .menu button:hover,
  .menu button:focus-visible {
    background: #efe9fa;
  }
  .menu .danger {
    color: #b0303a;
  }
</style>
