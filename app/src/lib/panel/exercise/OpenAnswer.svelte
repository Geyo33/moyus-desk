<script lang="ts">
  // Written answer for open exercises: a multi-line box with a word (or character) count.
  // Enter is a new line; Ctrl+Enter submits (handled by ExerciseView). Over the limit is shown, not blocked.
  import { countChars, countWords, type Answer } from '$lib/study/present';

  let { maxWords, maxChars, onanswer }: { maxWords: number | null; maxChars: number | null; onanswer: (a: Answer | null) => void } =
    $props();

  let text = $state('');
  const words = $derived(countWords(text));
  const chars = $derived(countChars(text));

  function oninput(e: Event & { currentTarget: HTMLTextAreaElement }) {
    text = e.currentTarget.value;
    const t = text.trim();
    onanswer(t ? { text: t } : null);
  }
</script>

<!-- svelte-ignore a11y_autofocus -->
<textarea aria-label="Answer" rows="6" autocomplete="off" spellcheck="false" autofocus {oninput}></textarea>
<p class="count">
  {#if maxChars !== null}
    <span class:over={chars > maxChars}>{chars} / {maxChars} characters</span>
  {/if}
  {#if maxWords !== null}
    <span class:over={words > maxWords}>{words} / {maxWords} words</span>
  {:else if maxChars === null}
    <span>{words} {words === 1 ? 'word' : 'words'}</span>
  {/if}
</p>

<style>
  textarea {
    box-sizing: border-box;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.25);
    font: inherit;
    font-size: 14px;
    resize: vertical;
  }
  .count {
    display: flex;
    gap: 12px;
    margin: 4px 0 0;
    font-size: 12px;
    opacity: 0.75;
  }
  .over {
    color: #b0303a;
    font-weight: 600;
  }
</style>
