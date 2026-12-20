<script lang="ts">
  // Always checkboxes, so the screen never tells how many choices are right. 1–9 toggle.
  import { untrack } from 'svelte';
  import type { Answer } from '$lib/study/present';
  import { hasModifier, isTextField } from './keys';

  let { exercise, onanswer }: { exercise: { choices: string[] }; onanswer: (a: Answer | null) => void } = $props();
  // Each exercise remounts this component (keyed in the panel), so the first value is the one.
  let checked = $state(untrack(() => exercise.choices.map(() => false)));

  function toggle(i: number) {
    checked[i] = !checked[i];
    const selected = checked.flatMap((c, j) => (c ? [j] : []));
    onanswer(selected.length ? { selected } : null);
  }

  function onkeydown(e: KeyboardEvent) {
    if (isTextField(e.target) || hasModifier(e)) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= checked.length) {
      e.preventDefault();
      toggle(n - 1);
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="choices">
  {#each exercise.choices as choice, i (i)}
    <label class="choice" class:on={checked[i]}>
      <input type="checkbox" aria-label={choice} checked={checked[i]} onchange={() => toggle(i)} />
      <span class="key" aria-hidden="true">{i + 1}</span>
      <span>{choice}</span>
    </label>
  {/each}
</div>

<style>
  .choices {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.15);
    cursor: pointer;
  }
  .choice.on {
    box-shadow: inset 0 0 0 2px #6b4fb3;
  }
  .key {
    min-width: 16px;
    font-size: 11px;
    opacity: 0.55;
  }
</style>
