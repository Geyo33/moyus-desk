<script lang="ts">
  // Dev builds: study time so far / time until the next ask (the debug study-time bar).
  type Props = { answered: number; total: number; label?: string };
  let { answered, total, label }: Props = $props();
  const pct = $derived(total > 0 ? Math.min(100, Math.round((100 * answered) / total)) : 0);
</script>

<div class="progress">
  <div class="track" role="progressbar" aria-label="Study time" aria-valuemin="0" aria-valuenow={answered} aria-valuemax={total}>
    <div class="fill" style="width:{pct}%"></div>
  </div>
  <span>{label ?? `${answered}/${total}`}</span>
</div>

<style>
  .progress {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }
  .track {
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: rgba(43, 33, 64, 0.12);
    overflow: hidden;
  }
  .fill {
    height: 100%;
    background: #6d5bd0;
  }
</style>
