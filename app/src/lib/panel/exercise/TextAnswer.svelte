<script lang="ts">
  // One-line answer for numeric (with its unit) and short_text. Enter is handled by ExerciseView.
  import type { Answer } from '$lib/study/present';

  let { unit = null, numeric = false, onanswer }: { unit?: string | null; numeric?: boolean; onanswer: (a: Answer | null) => void } =
    $props();

  function oninput(e: Event & { currentTarget: HTMLInputElement }) {
    const text = e.currentTarget.value.trim();
    onanswer(text ? { text } : null);
  }
</script>

<div class="row">
  <!-- svelte-ignore a11y_autofocus -->
  <input type="text" aria-label="Answer" inputmode={numeric ? 'decimal' : 'text'} autocomplete="off" spellcheck="false" autofocus {oninput} />
  {#if unit}<span class="unit">{unit}</span>{/if}
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.25);
    font: inherit;
    font-size: 14px;
  }
  .unit {
    opacity: 0.75;
  }
</style>
