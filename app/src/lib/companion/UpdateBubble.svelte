<script lang="ts">
  // Asked once, to people who never saw the updates tick of the first launch: nothing is checked
  // automatically before an answer.
  type Props = { onanswer: (weekly: boolean) => void };
  let { onanswer }: Props = $props();
</script>

<div class="bubble" role="dialog" aria-label="Moyu asks about updates">
  <p>I'll look for updates once a week. OK?</p>
  <div class="row">
    <button class="primary" onclick={() => onanswer(true)}>OK</button>
    <button onclick={() => onanswer(false)}>Turn off</button>
  </div>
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
  .row {
    display: flex;
    gap: 6px;
  }
  button {
    flex: 1;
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
