<script lang="ts">
  // Cards with ↑/↓ buttons. A focused card moves with Alt+↑/↓; plain arrows move focus.
  import { onMount, tick, untrack } from 'svelte';
  import type { Answer } from '$lib/study/present';

  let { exercise, onanswer }: { exercise: { items: string[] }; onanswer: (a: Answer | null) => void } = $props();
  let items = $state(untrack(() => [...exercise.items]));
  let list: HTMLOListElement;

  onMount(() => onanswer({ order: [...items] }));

  async function move(i: number, d: -1 | 1, refocus = false) {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    onanswer({ order: [...items] });
    if (refocus) {
      await tick();
      (list.children[j] as HTMLElement | undefined)?.focus();
    }
  }

  function onkeydown(e: KeyboardEvent, i: number) {
    if (e.target !== e.currentTarget) return; // keys on the card's own buttons
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const d = e.key === 'ArrowUp' ? -1 : 1;
    if (e.altKey) move(i, d, true);
    else (list.children[i + d] as HTMLElement | undefined)?.focus();
  }
</script>

<ol bind:this={list}>
  {#each items as item, i (item)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <li tabindex="0" aria-label={item} onkeydown={(e) => onkeydown(e, i)}>
      <span class="text">{item}</span>
      <button type="button" aria-label="Move {item} up" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
      <button type="button" aria-label="Move {item} down" disabled={i === items.length - 1} onclick={() => move(i, 1)}>↓</button>
    </li>
  {/each}
</ol>

<style>
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 8px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.15);
  }
  li:focus-visible {
    outline: 2px solid #6b4fb3;
  }
  .text {
    flex: 1;
  }
  button {
    width: 26px;
    height: 24px;
    border: none;
    border-radius: 6px;
    background: rgba(43, 33, 64, 0.07);
    color: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.3;
    cursor: default;
  }
</style>
