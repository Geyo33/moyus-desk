<script lang="ts">
  // Two columns: pick a left item, then a right item, to link them (same number on both).
  // Picking a linked item (left, or right with nothing picked) unlinks it. Arrows move focus within
  // and across columns.
  import type { Answer } from '$lib/study/present';

  let { exercise, onanswer }: { exercise: { left: string[]; right: string[] }; onanswer: (a: Answer | null) => void } = $props();
  /** left index → right index */
  let links = $state<Record<number, number>>({});
  let picked = $state<number | null>(null);
  const leftEls: HTMLButtonElement[] = [];
  const rightEls: HTMLButtonElement[] = [];

  const leftOf = (j: number) => Object.entries(links).find(([, r]) => r === j)?.[0];

  function report() {
    const done = exercise.left.every((_, i) => links[i] !== undefined);
    onanswer(done ? { pairs: exercise.left.map((l, i) => [l, exercise.right[links[i]]] as [string, string]) } : null);
  }

  function pickLeft(i: number) {
    if (links[i] !== undefined) {
      delete links[i];
      picked = null;
      report();
    } else {
      picked = picked === i ? null : i;
    }
  }

  function pickRight(j: number) {
    const prev = leftOf(j);
    if (picked === null) {
      // Nothing picked: a linked right item unlinks, like a linked left item does.
      if (prev !== undefined) {
        delete links[Number(prev)];
        report();
      }
      return;
    }
    if (prev !== undefined) delete links[Number(prev)];
    links[picked] = j;
    picked = null;
    report();
  }

  function onkeydown(e: KeyboardEvent, side: 'left' | 'right', i: number) {
    const cols = { left: leftEls, right: rightEls };
    let target: HTMLButtonElement | undefined;
    if (e.key === 'ArrowUp') target = cols[side][i - 1];
    else if (e.key === 'ArrowDown') target = cols[side][i + 1];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const other = cols[e.key === 'ArrowLeft' ? 'left' : 'right'];
      target = other[Math.min(i, other.length - 1)];
    } else return;
    e.preventDefault();
    target?.focus();
  }
</script>

<div class="cols">
  <div class="col">
    {#each exercise.left as item, i (i)}
      <button
        type="button"
        bind:this={leftEls[i]}
        class:picked={picked === i}
        class:linked={links[i] !== undefined}
        aria-pressed={picked === i}
        onclick={() => pickLeft(i)}
        onkeydown={(e) => onkeydown(e, 'left', i)}
      >
        <span class="text">{item}</span>
        {#if links[i] !== undefined}<span class="badge" aria-hidden="true">{i + 1}</span>{/if}
      </button>
    {/each}
  </div>
  <div class="col">
    {#each exercise.right as item, j (j)}
      {@const l = leftOf(j)}
      <button
        type="button"
        bind:this={rightEls[j]}
        class:linked={l !== undefined}
        onclick={() => pickRight(j)}
        onkeydown={(e) => onkeydown(e, 'right', j)}
      >
        {#if l !== undefined}<span class="badge" aria-hidden="true">{Number(l) + 1}</span>{/if}
        <span class="text">{item}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .cols {
    display: flex;
    gap: 10px;
  }
  .col {
    flex: 1;
    /* Long words wrap (overflow-wrap from the panel) instead of widening a column. */
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 8px;
    border: none;
    border-radius: 8px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.15);
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  button.picked {
    box-shadow: inset 0 0 0 2px #6b4fb3;
  }
  button.linked {
    background: #f1ecfb;
  }
  .badge {
    min-width: 18px;
    height: 18px;
    border-radius: 9px;
    background: #6b4fb3;
    color: white;
    font-size: 11px;
    line-height: 18px;
    text-align: center;
  }
</style>
