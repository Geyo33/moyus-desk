<script lang="ts">
  // The result bubble: the exam is revealed and its results wait to be opened.
  /** bonus: the one-time first-pass bonus, or null. */
  type Props = { passed: boolean; score: number; points: number | null; bonus?: number | null; unlocked: string[]; onopen: () => void };
  let { passed, score, points, bonus = null, unlocked, onopen }: Props = $props();
  const pct = $derived(Math.round(score * 100));
</script>

<div class="bubble" role="dialog" aria-label="Exam result">
  <p class="head">{passed ? `Passed! ${pct}%` : `Not this time: ${pct}%`}</p>
  {#if points}<p class="pts"><span>+{points} ★</span>{#if bonus}<span class="bonus">+{bonus} ★ first pass</span>{/if}</p>{/if}
  {#each unlocked as name (name)}<p class="new">New: {name}!</p>{/each}
  <button class="primary" onclick={onopen}>See results</button>
</div>

<style>
  .bubble {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: white;
    box-shadow: 0 2px 10px rgba(43, 33, 64, 0.22);
    cursor: default;
  }
  /* Tail pointing at the companion on the right. */
  .bubble::after {
    content: '';
    position: absolute;
    right: -7px;
    top: 18px;
    border: 7px solid transparent;
    border-right: 0;
    border-left-color: white;
  }
  p {
    margin: 0;
  }
  .head {
    font-weight: 600;
  }
  .pts,
  .new {
    color: #8a6a00;
    font-weight: 600;
  }
  /* The bonus wraps under the points when the bubble is narrow. */
  .pts {
    display: flex;
    flex-wrap: wrap;
    column-gap: 8px;
  }
  button {
    border: none;
    border-radius: 8px;
    padding: 5px 8px;
    font: inherit;
    cursor: pointer;
  }
  .primary {
    background: #6d5bd0;
    color: white;
  }
  .primary:hover,
  .primary:focus-visible {
    background: #5a48bd;
  }
</style>
