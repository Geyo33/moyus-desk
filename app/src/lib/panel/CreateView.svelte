<script lang="ts">
  // Create a topic: a form → the filled prompt copied and the chat site opened →
  // the user brings the reply to the Import view, which applies the form's pass score and exercises.
  import type { CreateApi } from '$lib/panel/createApi';
  import type { PendingCreate, SavedForm } from '$lib/settings';
  import {
    buildCreationPrompt,
    CHAT_SITES,
    DEFAULT_FORM,
    EXERCISES,
    formReady,
    LIMITS,
    PASS_PERCENT,
    siteName,
    siteUrl,
    type ChatSite,
    type CreateForm,
  } from '$lib/topics/createPrompt';

  let { saved, pending = null, hasProvider, api }: { saved: SavedForm | null; pending?: PendingCreate | null; hasProvider: boolean; api: CreateApi } = $props();

  // The saved form only seeds the first render; later edits stay local.
  // svelte-ignore state_referenced_locally
  let form = $state<CreateForm>({ ...DEFAULT_FORM, ...(saved ?? {}), subject: '', openAllowed: false });
  let more = $state(false);
  // A prompt copied earlier (the window was closed after Copy) opens on a short resume screen.
  // svelte-ignore state_referenced_locally
  let screen = $state<'resume' | 'form' | 'ready'>(pending ? 'resume' : 'form');
  let clearError = $state(false);
  let copyError = $state(false);
  let openError = $state(false);
  let saveError = $state(false);
  let busy = false;

  const SITES: [ChatSite, string][] = [...Object.entries(CHAT_SITES).map(([k, v]) => [k as ChatSite, v.name] as [ChatSite, string]), ['other', 'Other…']];

  const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  /** The number fields while typing can be anything; what's used is in range. */
  const exercises = $derived(clamp(form.exercises, EXERCISES.min, EXERCISES.max, DEFAULT_FORM.exercises));
  const passPercent = $derived(clamp(form.passPercent, PASS_PERCENT.min, PASS_PERCENT.max, DEFAULT_FORM.passPercent));
  const used = $derived<CreateForm>({ ...form, exercises, passPercent });
  const ready = $derived(formReady(used));
  const name = $derived(siteName(used));
  const url = $derived(siteUrl(used));
  const badUrl = $derived(form.site === 'other' && form.customUrl.trim() !== '' && url === null);

  async function copyPrompt() {
    try {
      await api.copy(buildCreationPrompt(used));
      copyError = false;
    } catch (e) {
      console.error(e);
      copyError = true;
    }
  }

  async function openSite() {
    if (!url) return;
    try {
      await api.openUrl(url);
      openError = false;
    } catch (e) {
      console.error(e);
      openError = true;
    }
  }

  async function startOver() {
    if (busy) return;
    busy = true;
    try {
      await api.clearPending();
      clearError = false;
      screen = 'form';
    } catch (e) {
      console.error(e);
      clearError = true;
    } finally {
      busy = false;
    }
  }

  const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  async function go() {
    if (!ready || busy) return;
    busy = true;
    try {
      const f = $state.snapshot(used);
      try {
        // Saved before copying, so the import can use the form even when the copy fails.
        await api.savePending({ exercisesPerCycle: f.exercises, passScore: f.passPercent / 100, subject: f.subject.trim(), at: new Date().toISOString() });
        const { subject: _s, openAllowed: _o, ...keep } = f;
        await api.saveForm(keep);
      } catch (e) {
        console.error(e);
        saveError = true;
        return;
      }
      saveError = false;
      await copyPrompt();
      await openSite();
      form = f;
      screen = 'ready';
    } finally {
      busy = false;
    }
  }

</script>

<section class="create">
  {#if screen === 'resume' && pending}
    <b>Instructions copied earlier</b>
    <div class="card small">
      <p class="muted">For “{pending.subject}” · {when(pending.at)}</p>
      <p>Paste the chat's answer in Import. Your pass score ({Math.round(pending.passScore * 100)}%) and exercises ({pending.exercisesPerCycle}) will be used when you save.</p>
    </div>
    <div class="tools">
      <button type="button" class="primary" onclick={() => api.openImport().catch(console.error)}>Go to import</button>
      <button type="button" onclick={startOver}>Start over</button>
    </div>
    {#if clearError}<p class="error">Couldn't start over. Try again.</p>{/if}
  {:else if screen !== 'ready'}
    <p class="intro">An AI chat (Claude, ChatGPT…) writes the topic for you. Moyu gives you the instructions to paste there, then you bring its answer back here. A free account is enough.</p>
    <label class="row"><span>Subject</span><input bind:value={form.subject} maxlength={LIMITS.subject} placeholder="e.g. French conditional, ch. 4 of my biology book" /></label>
    <label class="row"><span>Level</span><input bind:value={form.level} maxlength={LIMITS.short} placeholder="e.g. B1, high school, beginner" /></label>
    <label class="row"><span>Explain in</span><input bind:value={form.uiLanguage} maxlength={LIMITS.short} placeholder="e.g. English" /></label>
    <label class="row"><span>Language to learn</span><input bind:value={form.targetLanguage} maxlength={LIMITS.short} placeholder="only for language topics" /></label>
    <label class="check"><input type="checkbox" bind:checked={form.material} />I'll add my own files (course, notes…)</label>
    <div class="row">
      <span>AI chat to use</span>
      <div class="chips">
        {#each SITES as [id, label] (id)}
          <button type="button" class="chip" class:on={form.site === id} aria-pressed={form.site === id} onclick={() => (form.site = id)}>{label}</button>
        {/each}
      </div>
    </div>
    {#if form.site === 'other'}
      <label class="row"><span>Chat site address</span><input bind:value={form.customUrl} maxlength="500" placeholder="https://…" /></label>
      {#if badUrl}<p class="error">Use an https:// address</p>{:else if !form.customUrl.trim()}<p class="muted">Enter the chat site's https:// address</p>{/if}
    {/if}
    <div class="card">
      <button type="button" class="fold" aria-expanded={more} onclick={() => (more = !more)}>{more ? '▾' : '▸'} More options</button>
      <span class="muted">{exercises} exercises · pass {passPercent}% · {form.openAllowed ? 'written answers included' : 'no written answers'}</span>
      {#if more}
        <label class="row"><span>Exercises before the exam</span><input type="number" min={EXERCISES.min} max={EXERCISES.max} bind:value={form.exercises} onblur={() => (form.exercises = exercises)} /></label>
        <label class="row"><span>Pass score (%)</span><input type="number" min={PASS_PERCENT.min} max={PASS_PERCENT.max} bind:value={form.passPercent} onblur={() => (form.passPercent = passPercent)} /></label>
        <label class="check"><input type="checkbox" bind:checked={form.openAllowed} />Include written answers (graded by AI)</label>
        {#if form.openAllowed}
          <p class="note">
            {hasProvider
              ? 'Your written answers are sent to your AI service for grading.'
              : 'Written answers need AI grading. Until you set it up, Moyu skips them.'}
          </p>
        {/if}
      {/if}
    </div>
    <div class="tools">
      <button type="button" class="primary" disabled={!ready} onclick={go}>Copy instructions &amp; open {name}</button>
      <button type="button" onclick={() => api.openLibrary().catch(console.error)}>Cancel</button>
    </div>
    {#if saveError}<p class="error">Couldn't save your form values. Try again.</p>{/if}
  {:else}
    <b>Instructions copied</b>
    <div class="card small">
      {#if copyError}<p class="error">Couldn't copy the instructions. Try Copy again.</p>{:else}<span class="ok">✓ Copied</span>{/if}
      {#if openError}<p class="error">Couldn't open your browser. Go to {url} yourself.</p>{:else}<span> · {name} opened in your browser</span>{/if}
      <p class="muted">{url}</p>
    </div>
    <ol class="card small">
      <li>If the chat has a "thinking" or "reasoning" mode, turn it on. It makes fewer mistakes.</li>
      {#if form.material}<li>Add your files to the chat.</li>{/if}
      <li>Click in the chat box, press <b>Ctrl+V</b> and send. It's a long text in English: that's normal, you don't need to read it.</li>
      <li>If it asks you a question first, answer it in the chat.</li>
      <li>Wait until it finishes. A long answer with a block of code is what you want. Copy the whole answer.</li>
      <li>Come back here, click "Go to import" and paste it. Moyu checks it for you.</li>
      <li>If it ends with <i>Say "next"…</i>, type <b>next</b> in the chat, then paste the new answer too.</li>
    </ol>
    <div class="tools">
      <button type="button" class="primary" onclick={() => api.openImport().catch(console.error)}>Go to import</button>
      <button type="button" onclick={copyPrompt}>Copy again</button>
      <button type="button" onclick={openSite}>Open {name} again</button>
      <button type="button" onclick={() => (screen = 'form')}>Back to form</button>
    </div>
  {/if}
</section>

<style>
  .create {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .intro {
    margin: 0;
    font-size: 12px;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .row > span {
    width: 118px;
    flex: none;
    font-size: 12px;
    opacity: 0.8;
  }
  input:not([type='checkbox']) {
    flex: 1;
    min-width: 0;
    padding: 4px 7px;
    border: none;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.18);
    font: inherit;
    font-size: 12px;
    color: inherit;
    background: white;
  }
  .card .row {
    margin-top: 6px;
  }
  .check {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
  }
  .card .check {
    margin-top: 6px;
  }
  .chips {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  button.chip {
    padding: 2px 9px;
    border-radius: 10px;
    font-size: 11px;
  }
  button.chip.on {
    background: #6b4fb3;
    color: white;
  }
  .card {
    padding: 8px 10px;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.12);
  }
  ol.card {
    margin: 0;
    padding-left: 30px;
  }
  ol.card li {
    margin: 2px 0;
  }
  button.fold {
    padding: 0;
    background: none;
    font-weight: 600;
  }
  .tools {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    margin-top: 4px;
  }
  p {
    margin: 4px 0 0;
  }
  button {
    padding: 5px 12px;
    border: none;
    border-radius: 8px;
    background: rgba(43, 33, 64, 0.08);
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  button.primary {
    background: #6b4fb3;
    color: white;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .muted {
    font-size: 12px;
    opacity: 0.7;
  }
  .small {
    font-size: 12px;
  }
  .ok {
    color: #2f7a3a;
    font-weight: 600;
  }
  .error {
    margin: 0;
    color: #b0303a;
    font-size: 12px;
  }
  .note {
    font-size: 11px;
    color: #8a5a00;
    background: #fff6e0;
    border-radius: 6px;
    padding: 4px 7px;
  }
</style>
