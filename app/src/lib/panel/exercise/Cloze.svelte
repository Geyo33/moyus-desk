<script lang="ts">
  // The sentence with an inline field per blank. Tab moves between blanks; Enter moves to the next
  // empty blank, and submits (in ExerciseView) once every blank is filled.
  import { untrack } from 'svelte';
  import type { Answer } from '$lib/study/present';

  let { exercise, onanswer }: { exercise: { parts: string[] }; onanswer: (a: Answer | null) => void } = $props();
  let blanks = $state(untrack(() => exercise.parts.slice(1).map(() => '')));
  const inputs: HTMLInputElement[] = [];

  function set(i: number, v: string) {
    blanks[i] = v;
    const trimmed = blanks.map((b) => b.trim());
    onanswer(trimmed.some((b) => b) ? { blanks: trimmed } : null);
  }

  function onkeydown(e: KeyboardEvent, i: number) {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return;
    const n = blanks.length;
    // k = n is this blank itself: empty, Enter stays here.
    for (let k = 1; k <= n; k++) {
      const j = (i + k) % n;
      if (!blanks[j].trim()) {
        // Not a submit: ExerciseView's window handler must not see it.
        e.preventDefault();
        e.stopPropagation();
        inputs[j].focus();
        return;
      }
    }
  }
</script>

<p class="sentence">
  {#each exercise.parts as part, i (i)}
    <span>{part}</span>
    {#if i < blanks.length}
      <input
        type="text"
        aria-label="Blank {i + 1}"
        autocomplete="off"
        spellcheck="false"
        size="8"
        bind:this={inputs[i]}
        oninput={(e) => set(i, e.currentTarget.value)}
        onkeydown={(e) => onkeydown(e, i)}
      />
    {/if}
  {/each}
</p>

<style>
  .sentence {
    margin: 0;
    font-size: 15px;
    line-height: 2.1;
  }
  input {
    padding: 3px 6px;
    border: none;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.3);
    font: inherit;
    font-size: 14px;
  }
</style>
