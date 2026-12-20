<script lang="ts">
  // Exam results: score, every exercise with your answer, the right answer and the explanation,
  // the lesson summaries, and this topic's past exams.
  import type { ResultsAction } from '$lib/panel/protocol';
  import type { ResultsPayload } from '$lib/study/results';

  let { payload, onaction }: { payload: ResultsPayload; onaction: (a: ResultsAction) => void } = $props();

  const KIND = { first: 'First exam', retake: 'Retake', replay: 'Replay' } as const;
  const pct = (s: number) => `${Math.round(s * 100)}%`;
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const mark = (it: ResultsPayload['items'][number]) =>
    it.kind === 'open' ? `${it.passed ? '✓' : '✗'} ${pct(it.score)}` : it.score >= 1 ? '✓' : it.score <= 0 ? '✗' : pct(it.score);

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onaction({ kind: 'close' });
    }
  }
</script>

<svelte:window {onkeydown} />

<section class="results">
  <header>
    <p class="kind">{KIND[payload.kind]} · {day(payload.date)}</p>
    <p class="score"><strong>{pct(payload.score)}</strong> <span class:pass={payload.passed} class:fail={!payload.passed}>{payload.passed ? 'Passed' : 'Not passed'}</span>{#if payload.points}<span class="pts">+{payload.points} ★</span>{/if}{#if payload.bonus}<span class="pts">+{payload.bonus} ★ first pass</span>{/if}</p>
    <p class="need">Pass score {pct(payload.passScore)}</p>
  </header>

  {#each payload.items as it, i (i)}
    <article aria-label="Exercise {i + 1}" class:right={it.kind === 'open' ? it.passed : it.score >= 1} class:wrong={it.kind === 'open' ? !it.passed : it.score <= 0}>
      <div class="top">
        <span class="lesson">{it.lessonTitle}</span>
        <span class="mark">{mark(it)}</span>
      </div>
      <p class="prompt">{it.prompt}</p>
      <p><span class="label">Your answer:</span> <span class="text">{it.yourAnswer}</span></p>
      <p><span class="label">{it.kind === 'open' ? 'Reference answer:' : 'Right answer:'}</span> <span class="text">{it.rightAnswer}</span></p>
      {#if it.feedback}<p class="feedback"><span class="label">Feedback:</span> <span class="text">{it.feedback}</span></p>{/if}
      <p class="explanation">{it.explanation}</p>
    </article>
  {/each}

  <h2>Lessons</h2>
  {#each payload.lessons as l, i (i)}
    <div class="lesson-sum">
      <h3>{l.title}</h3>
      <p>{l.summary}</p>
    </div>
  {/each}

  {#if payload.history.length > 1}
    <h2>Past exams</h2>
    <ul aria-label="Past exams">
      {#each payload.history as h (h.examId)}
        <li>
          <button type="button" disabled={h.examId === payload.examId} onclick={() => onaction({ kind: 'show', examId: h.examId })}>
            {day(h.date)} · {KIND[h.kind]} · {pct(h.score)}{h.points ? ` · +${h.points} ★` : ''}
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="tools">
    <button type="button" class="primary" onclick={() => onaction({ kind: 'close' })}>Close</button>
  </div>
</section>

<style>
  .results {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  header p {
    margin: 0;
  }
  .kind,
  .need {
    font-size: 12px;
    opacity: 0.7;
  }
  .score strong {
    font-size: 22px;
  }
  .pass {
    color: #2f7d4a;
    font-weight: 600;
  }
  .fail {
    color: #b0303a;
    font-weight: 600;
  }
  .pts {
    margin-left: 8px;
    color: #8a6a00;
    font-weight: 600;
  }
  article {
    padding: 10px 12px;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.1);
    border-left: 4px solid #d9a441;
  }
  article.right {
    border-left-color: #3f9a5c;
  }
  article.wrong {
    border-left-color: #c9464f;
  }
  article p {
    margin: 4px 0 0;
  }
  .top {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
  }
  .lesson {
    opacity: 0.7;
  }
  .mark {
    font-weight: 600;
  }
  .prompt {
    font-weight: 600;
    white-space: pre-wrap;
  }
  .label {
    opacity: 0.7;
  }
  /* Answers keep their line breaks (open answers, multi-line prompts). */
  .text {
    white-space: pre-wrap;
  }
  .explanation {
    font-size: 12px;
    opacity: 0.85;
  }
  h2 {
    font-size: 14px;
    margin: 8px 0 0;
  }
  h3 {
    font-size: 13px;
    margin: 0;
  }
  .lesson-sum p {
    margin: 2px 0 0;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  button {
    padding: 5px 12px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }
  button:disabled {
    cursor: default;
    opacity: 0.6;
  }
  .primary {
    background: #6d5bd0;
    color: white;
  }
  .tools {
    display: flex;
    justify-content: flex-end;
  }
</style>
