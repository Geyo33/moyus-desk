<script lang="ts">
  // Accented letters for the topic's target language. Inserts at the caret of the last focused
  // field without taking focus; Shift+click gives the capital.
  let { letters, target }: { letters: string[]; target: () => HTMLInputElement | HTMLTextAreaElement | null } = $props();

  function insert(e: MouseEvent, letter: string) {
    const el = target();
    if (!el) return;
    const ch = e.shiftKey ? letter.toLocaleUpperCase() : letter;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    el.setRangeText(ch, start, end, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  }
</script>

<div class="accents" role="group" aria-label="Accented letters">
  {#each letters as letter (letter)}
    <button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={(e) => insert(e, letter)}>{letter}</button>
  {/each}
</div>

<style>
  .accents {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;
  }
  button {
    min-width: 26px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: rgba(43, 33, 64, 0.07);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  button:hover {
    background: rgba(43, 33, 64, 0.14);
  }
</style>
