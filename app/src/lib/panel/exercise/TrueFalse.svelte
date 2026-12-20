<script lang="ts">
  // Two large buttons that select (Enter or Submit sends). T / F select.
  import type { Answer } from '$lib/study/present';
  import { hasModifier, isTextField } from './keys';

  let { onanswer }: { onanswer: (a: Answer | null) => void } = $props();
  let value = $state<boolean | null>(null);

  function pick(v: boolean) {
    value = v;
    onanswer({ value: v });
  }

  function onkeydown(e: KeyboardEvent) {
    if (isTextField(e.target) || hasModifier(e)) return;
    const k = e.key.toLowerCase();
    if (k === 't' || k === 'f') {
      e.preventDefault();
      pick(k === 't');
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="tf">
  <button type="button" data-select aria-pressed={value === true} onclick={() => pick(true)}>True</button>
  <button type="button" data-select aria-pressed={value === false} onclick={() => pick(false)}>False</button>
</div>

<style>
  .tf {
    display: flex;
    gap: 10px;
  }
  button {
    flex: 1;
    padding: 18px 0;
    border: none;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.15);
    font: inherit;
    font-size: 15px;
    color: inherit;
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    box-shadow: inset 0 0 0 2px #6b4fb3;
    background: #f1ecfb;
  }
</style>
