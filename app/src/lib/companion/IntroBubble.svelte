<script lang="ts">
  // The first-launch intro: Moyu introduces itself in four bubbles; the last opens the Welcome view.
  type Props = { step: 1 | 2 | 3 | 4; onnext: () => void };
  let { step, onnext }: Props = $props();

  const BUTTON = { 1: 'Hi Moyu!', 2: 'Next', 3: 'Sounds good', 4: 'Pick a topic' } as const;
</script>

<div class="bubble" role="dialog" aria-label="Moyu says hello">
  <p>
    {#if step === 1}
      <b>Hi! I'm Moyu.</b> I'm going to study right here on your desk.
    {:else if step === 2}
      Now and then I'll raise my hand and ask for help. (Shh, it's really an exercise for <i>you</i>.)
    {:else if step === 3}
      After a while I take an exam built from your answers. Pass it and we earn ★ for my wardrobe.
    {:else}
      So, what should I study first?
    {/if}
  </p>
  <button class="primary" onclick={onnext}>{BUTTON[step]}</button>
</div>

<style>
  .bubble {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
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
    top: 22px;
    border: 7px solid transparent;
    border-right: 0;
    border-left-color: white;
  }
  p {
    margin: 0;
  }
  button {
    border: none;
    border-radius: 8px;
    padding: 5px 8px;
    font: inherit;
    color: inherit;
    background: rgba(43, 33, 64, 0.08);
    cursor: pointer;
  }
  button:hover,
  button:focus-visible {
    background: rgba(43, 33, 64, 0.16);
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
