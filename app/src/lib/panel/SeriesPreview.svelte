<script lang="ts">
  // Preview of a whole series before it's saved: shared header, one block per part
  // with its counts, warnings and one sample question (no answers).
  import { previewFacts } from '$lib/topics/saveTopic';
  import { seriesTitle } from '$lib/topics/series';
  import type { Topic } from '$lib/topics/schema';
  import { formatIssue, type Issue } from '$lib/topics/validate';

  let { parts, typeNames }: { parts: { topic: Topic; warnings: Issue[] }[]; typeNames: Record<string, string> } = $props();

  let open = $state<number | null>(null);
  const first = $derived(parts[0].topic.meta);
  const title = $derived(seriesTitle(parts.map((p) => p.topic.meta.title)));
  const sources = $derived([...new Set(parts.flatMap((p) => p.topic.meta.sources ?? []))]);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
</script>

<b>{title}</b> <span class="muted">· series of {parts.length}</span>
<p class="muted">
  {[first.level, `explained in ${first.uiLanguage}`, first.targetLanguage && `learning ${first.targetLanguage}`].filter(Boolean).join(' · ')}
</p>
{#if sources.length}<p class="muted">Sources: {sources.join('; ')}</p>{/if}
<ul class="parts">
  {#each parts as p, i (i)}
    {@const f = previewFacts(p.topic)}
    <li>
      <span>
        <b>{p.topic.series?.part ?? i + 1} · {p.topic.meta.title}</b>
        <span class="muted">
          {plural(p.topic.exercises.length, 'exercise')}: {f.counts.map(([t, n]) => `${n} ${typeNames[t] ?? t}`).join(' · ')}{f.offline ? ' · works offline' : ''}
        </span>
        {#if p.warnings.length}
          <button type="button" class="link" onclick={() => (open = open === i ? null : i)}>⚠ {p.warnings.length}</button>
        {/if}
      </span>
      {#if open === i}
        {#each p.warnings as w, k (k)}<span class="warn">⚠ {formatIssue(w)}</span>{/each}
      {/if}
      {#if f.sample}<span class="sample">{f.sample}</span>{/if}
    </li>
  {/each}
</ul>

<style>
  p {
    margin: 4px 0 0;
  }
  .parts {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    font-size: 12px;
  }
  .parts li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 0;
    border-top: 1px solid rgba(43, 33, 64, 0.07);
  }
  .muted {
    font-size: 12px;
    opacity: 0.7;
  }
  .warn {
    color: #8a5a00;
  }
  .sample {
    background: #f3effb;
    border-radius: 8px;
    padding: 4px 8px;
  }
  button.link {
    padding: 0;
    border: none;
    background: none;
    color: #8a5a00;
    font: inherit;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
