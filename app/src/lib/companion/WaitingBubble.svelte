<script lang="ts">
  // The waiting bubble: the active topic's exam is over but its grades haven't come yet.
  // Says why in plain words and offers the fix (Retry now, the Provider view).
  import { needsProvider, waitingText, type WaitingInfo } from '$lib/study/status';

  type Props = { waiting: WaitingInfo; nowMs: number; onretry: () => void; onprovider: () => void };
  let { waiting, nowMs, onretry, onprovider }: Props = $props();
  const line = $derived(waitingText(waiting, nowMs));
</script>

<div class="bubble" role="dialog" aria-label="Waiting for results">
  <p class="head">Waiting for results</p>
  <p class="line">{line}</p>
  <div class="buttons">
    <button class="primary" disabled={waiting.inFlight} onclick={onretry}>Retry now</button>
    {#if needsProvider(waiting)}<button onclick={onprovider}>Provider…</button>{/if}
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
  .line {
    font-size: 11px;
  }
  .buttons {
    display: flex;
    gap: 6px;
  }
  button {
    flex: 1;
    border: none;
    border-radius: 8px;
    padding: 5px 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .primary {
    background: #6d5bd0;
    color: white;
  }
</style>
