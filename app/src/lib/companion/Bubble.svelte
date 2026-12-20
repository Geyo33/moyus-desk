<script lang="ts">
  // The question bubble in the free left side: the companion asks for help with one exercise.
  type Props = { lessonTitle: string; onaction: (k: 'help' | 'later' | 'skip') => void };
  let { lessonTitle, onaction }: Props = $props();
</script>

<div class="bubble" role="dialog" aria-label="Question">
  <p class="ask">Can you help me?</p>
  <p class="lesson">{lessonTitle}</p>
  <button class="primary" onclick={() => onaction('help')}>Help now</button>
  <div class="row">
    <button onclick={() => onaction('later')}>Later</button>
    <button onclick={() => onaction('skip')}>Skip</button>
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
  .ask {
    font-weight: 600;
  }
  .lesson {
    font-size: 11px;
    opacity: 0.75;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  .row button {
    flex: 1;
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
