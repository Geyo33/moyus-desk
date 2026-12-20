<script lang="ts">
  // Import a topic: Paste → Check → Save, one screen at a time. A long topic sent
  // over several replies waits as a draft (kept in the DB) until its last reply arrives.
  // A series is collected part by part in the same draft, then saved in one go.
  import { onMount } from 'svelte';
  import type { ImportApi } from '$lib/panel/importApi';
  import { readPaste, type Draft } from '$lib/topics/importer';
  import { fileNameFor, prepareForSave, previewFacts, sameTopic } from '$lib/topics/saveTopic';
  import { countWarning, formatIssue, validateTopic, type Issue } from '$lib/topics/validate';
  import {
    PART_ALONE, decodeShare, localTopics, matchShare, planReplace, planSharedSave, shareObjectIn, sharedForSave,
    type LocalTopic, type ShareKind, type ShareMatch,
  } from '$lib/topics/share';
  import type { Topic } from '$lib/topics/schema';
  import type { PendingCreate } from '$lib/settings';
  import { planSeriesSave } from '$lib/topics/saveTopic';
  import { replacePart, seriesStepFor, seriesTitle, type SeriesDraft, type SeriesStep } from '$lib/topics/series';
  import SeriesCollect from './SeriesCollect.svelte';
  import SeriesPreview from './SeriesPreview.svelte';

  /** onsaved: opened from the first-launch Welcome view; Continue hands the saved topic back to it. */
  let { api, onsaved }: { api: ImportApi; onsaved?: (source: string, title: string) => void } = $props();

  /** A shared file: its kind and how it compares with the library. */
  type Shared = { kind: ShareKind; match: ShareMatch };

  type Screen =
    | { kind: 'loading' }
    | { kind: 'paste'; message?: string }
    | { kind: 'more'; draft: Draft; exercises: number; message?: string; resend?: string }
    | { kind: 'ask'; draft: Draft; title: string; text: string }
    | { kind: 'problems'; title: string | null; errors: Issue[]; fixPrompt: string }
    /**
     * restore: the old file name of a saved topic with this content whose file is gone (saving there reconnects its progress).
     * pending: the create form's values; useFile: the user chose the file's values instead.
     * fromDraft: the last reply of a long topic; its draft stays until the save, so Back returns to it.
     */
    | { kind: 'ready'; topic: Topic; warnings: Issue[]; duplicate: boolean; restore: string | null; pending: PendingCreate | null; useFile: boolean; shared: Shared | null; fromDraft?: boolean; message?: string }
    | { kind: 'saved'; name: string; title: string }
    /** Collecting the parts of a series; `single`: a single topic was pasted (asks before discarding). */
    | { kind: 'series'; draft: SeriesDraft; notes: string[]; ask: { part: number; block: Record<string, unknown> } | null; resend: { part: number; prompt: string } | null; single: Record<string, unknown> | null; fixing: number | null }
    /** draft: null for a shared series (nothing was collected). */
    | { kind: 'series-ready'; draft: SeriesDraft | null; parts: { topic: Topic; warnings: Issue[] }[]; duplicate: boolean; pending: PendingCreate | null; useFile: boolean; shared: Shared | null; message?: string }
    | { kind: 'series-saved'; names: string[]; title: string };

  let screen = $state<Screen>({ kind: 'loading' });
  let busy = false;
  /** Discard was pressed on the long-topic card: ask first. */
  let confirmDiscard = $state(false);
  let copied = $state(false);
  /** The preview shows the first warnings; the rest behind a toggle. */
  const MAX_WARNINGS = 3;
  let allWarnings = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const TYPE_NAMES: Record<string, string> = {
    mcq: 'mcq', true_false: 'true/false', numeric: 'numeric', short_text: 'short text', cloze: 'fill', ordering: 'order', matching: 'match', open: 'open',
  };
  const step = $derived(
    screen.kind === 'problems' || (screen.kind === 'series' && screen.fixing !== null) ? 2
      : screen.kind === 'ready' || screen.kind === 'series-ready' ? 3
      : screen.kind === 'saved' || screen.kind === 'series-saved' ? 0 : 1,
  );
  const draftCount = (d: Draft) => (Array.isArray(d.topic.exercises) ? d.topic.exercises.length : 0);

  onMount(() => {
    let unlisten: (() => void) | undefined;
    let gone = false;
    void guarded(resume);
    api.onDrop((paths) => void fromPath(paths[0])).then((u) => (gone ? u() : (unlisten = u))).catch(console.error);
    return () => {
      gone = true;
      unlisten?.();
      clearTimeout(copyTimer);
    };
  });

  /** The Paste step, or the draft still waiting in the DB (a shared file may have been opened in between). */
  async function resume() {
    let d: Draft | SeriesDraft | null;
    try {
      d = await api.getDraft();
    } catch (e) {
      console.error(e);
      d = null;
    }
    if (d?.kind === 'series') return seriesStep(seriesStepFor(d));
    screen = d ? { kind: 'more', draft: d, exercises: draftCount(d) } : { kind: 'paste' };
  }

  /** Runs one input at a time; a second click or paste while busy is ignored. */
  async function guarded(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (e) {
      console.error(e);
      showMessage(`Something went wrong: ${e}`);
    } finally {
      busy = false;
    }
  }

  const currentDraft = () => (screen.kind === 'more' || screen.kind === 'ask' || screen.kind === 'series' ? screen.draft : null);

  function showMessage(message: string) {
    if (screen.kind === 'more') screen = { ...screen, message };
    else if (screen.kind === 'series') screen = { ...screen, notes: [message], ask: null, single: null };
    else screen = { kind: 'paste', message };
  }

  const accepting = () =>
    screen.kind === 'paste' || screen.kind === 'more' || screen.kind === 'problems' || (screen.kind === 'series' && !screen.ask && !screen.single);

  const collecting = (draft: SeriesDraft): Extract<Screen, { kind: 'series' }> => ({ kind: 'series', draft, notes: [], ask: null, resend: null, single: null, fixing: null });

  /** A step of a series: kept in the draft before the screen changes, so a close loses nothing. */
  async function seriesStep(st: SeriesStep) {
    if (st.kind === 'single') {
      screen = { ...collecting(st.draft), single: st.block };
      return;
    }
    if (st.kind === 'collecting' && !Object.keys(st.draft.parts).length && !st.draft.partial) {
      // Nothing in the paste fitted a series: no draft to keep, just say why.
      screen = { kind: 'paste', message: st.notes.join(' ') || 'No part found in what you pasted.' };
      return;
    }
    await api.saveDraft(st.draft);
    if (st.kind === 'collecting') {
      screen = { kind: 'series', draft: st.draft, notes: st.notes, ask: st.ask, resend: st.resend, single: null, fixing: null };
      return;
    }
    const saved = (await localTopics(await api.listFiles())).map((l) => l.topic);
    const duplicate = st.parts.every((p) => saved.some((t) => sameContent(t, p.topic)));
    const pending = await api.getPending().catch((e) => {
      console.error(e);
      return null;
    });
    screen = { kind: 'series-ready', draft: st.draft, parts: st.parts, duplicate, pending, useFile: false, shared: null };
  }

  async function take(text: string, draft: Draft | SeriesDraft | null = currentDraft()) {
    confirmDiscard = false;
    const share = shareObjectIn(text);
    if (share) return takeShared(share);
    const s = readPaste(text, draft);
    if (s.kind === 'nothing') return showMessage('No topic found in what you pasted.');
    if (s.kind === 'several') return showMessage('This answer holds several topics. Paste them one at a time, or copy just the last code block.');
    if (s.kind === 'series') return seriesStep(s.step);
    if (s.kind === 'ask-discard') {
      screen = { kind: 'ask', draft: s.draft, title: s.title, text };
      return;
    }
    if (s.kind === 'resend') {
      const n = s.draft.replies + 1;
      screen = { kind: 'more', draft: s.draft, exercises: draftCount(s.draft), message: `Answer ${n} couldn't be read (cut off or broken). Ask for it again:`, resend: s.prompt };
      return;
    }
    if (s.kind === 'more') {
      await api.saveDraft(s.draft);
      screen = { kind: 'more', draft: s.draft, exercises: s.exercises };
      return;
    }
    if (s.kind === 'problems') {
      // The fix prompt asks for the whole file again: the replies so far are no longer needed.
      if (draft) await api.deleteDraft();
      screen = { kind: 'problems', title: s.title, errors: s.errors, fixPrompt: s.fixPrompt };
      return;
    }
    const files = await api.listFiles();
    const duplicate = (await localTopics(files)).some((l) => sameContent(l.topic, s.topic));
    // Already saved: nothing to come back to. Else the draft stays until the save.
    if (draft && duplicate) await api.deleteDraft();
    const restore = await restoreName(files.map((f) => f.name), s.topic);
    const pending = await api.getPending().catch((e) => {
      console.error(e);
      return null;
    });
    allWarnings = false;
    screen = { kind: 'ready', topic: s.topic, warnings: s.warnings, duplicate, restore, pending, useFile: false, shared: null, fromDraft: !!draft && !duplicate };
  }

  /** The old file name of a saved topic with this content whose file is gone (saving there reconnects its progress). */
  async function restoreName(names: string[], topic: Topic): Promise<string | null> {
    const present = new Set(names.map((n) => n.toLowerCase()));
    return (await api.listStored()).find((c) => !present.has(c.source.toLowerCase()) && sameContent(c.topic, topic))?.source ?? null;
  }

  /** A shared file: decoded and checked (it's untrusted), then previewed. Any draft is left alone. */
  async function takeShared(share: unknown) {
    const d = await decodeShare(share);
    if (!d.ok) return showMessage(d.error);
    // A part file copied out of the topics folder: alone it would sit locked behind missing parts.
    if (d.kind === 'topic' && (d.topics[0].series?.of ?? 1) > 1) return showMessage(PART_ALONE);
    const files = await api.listFiles();
    const match = await matchShare(d.topics, d.kind, await localTopics(files));
    const shared: Shared = { kind: d.kind, match };
    const parts = d.topics.map((topic) => ({ topic, warnings: validateTopic(topic).warnings }));
    allWarnings = false;
    if (d.kind === 'series') {
      screen = { kind: 'series-ready', draft: null, parts, duplicate: match.kind === 'same', pending: null, useFile: false, shared };
      return;
    }
    const restore = await restoreName(files.map((f) => f.name), parts[0].topic);
    screen = { kind: 'ready', ...parts[0], duplicate: match.kind === 'same', restore, pending: null, useFile: false, shared };
  }

  /** Save, Keep both or Replace for a shared file. Names are read now, so a retry gets fresh ones. */
  const saveShared = (mode: 'new' | 'keep-both' | 'replace') =>
    guarded(async () => {
      const s = screen;
      if ((s.kind !== 'ready' && s.kind !== 'series-ready') || !s.shared) return;
      const topics = s.kind === 'ready' ? [s.topic] : s.parts.map((p) => p.topic);
      let names: string[];
      try {
        const files = await api.listFiles();
        const taken = files.map((f) => f.name);
        if (mode === 'replace' && s.shared.match.kind === 'version') {
          const plan = await planReplace(topics, s.shared.kind, s.shared.match.local, taken);
          await api.replaceFiles(plan.writes, plan.deletes);
          names = plan.writes.map((w) => w.name);
        } else {
          const local: LocalTopic[] = await localTopics(files);
          const ready = sharedForSave(topics, local, mode === 'keep-both' ? 'keep-both' : 'new');
          const out = await planSharedSave(ready, taken, s.kind === 'ready' && mode === 'new' ? s.restore : null);
          await api.saveFiles(out);
          names = out.map((f) => f.name);
        }
      } catch (e) {
        if (screen.kind === s.kind) screen = { ...s, message: `Couldn't save: ${e}` } as Screen;
        return;
      }
      screen = s.kind === 'ready' ? { kind: 'saved', name: names[0], title: s.topic.meta.title } : { kind: 'series-saved', names, title: seriesTitle(topics.map((t) => t.meta.title)) };
    });

  const pasteClipboard = () => guarded(async () => take(await api.readClipboard()));

  const openFile = () =>
    guarded(async () => {
      const path = await api.pickFile();
      if (path) await readFile(path);
    });

  async function readFile(path: string) {
    const f = await api.readPath(path);
    if (f.text == null) return showMessage(`${f.name}: ${f.error ?? "Can't read the file"}`);
    await take(f.text);
  }

  function fromPath(path: string | undefined) {
    if (!path || !accepting()) return;
    return guarded(() => readFile(path));
  }

  function onpaste(e: ClipboardEvent) {
    if (!accepting()) return;
    const text = e.clipboardData?.getData('text') ?? '';
    e.preventDefault();
    void guarded(() => take(text));
  }

  const discardDraft = () =>
    guarded(async () => {
      confirmDiscard = false;
      await api.deleteDraft();
      screen = { kind: 'paste' };
    });

  /** "Discard it": the waiting draft goes, the new paste is read on its own. */
  const replaceDraft = (text: string) =>
    guarded(async () => {
      await api.deleteDraft();
      await take(text, null);
    });

  const keepWaiting = (draft: Draft) => (screen = { kind: 'more', draft, exercises: draftCount(draft) });

  async function copyFix(text: string) {
    await api.copy(text);
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 2000);
  }

  /** Same topic whatever its session: a copy saved with the create form's values is still this topic. */
  const sameContent = (saved: Topic, t: Topic) => sameTopic(saved, { ...t, session: saved.session });

  /** The preview's warnings, with the exercise-count one following the session in use. */
  function warningsFor(s: { topic: Topic; warnings: Issue[]; pending: PendingCreate | null; useFile: boolean }): Issue[] {
    if (!s.pending || s.useFile) return s.warnings;
    const n = s.topic.exercises.length;
    const old = countWarning(n, s.topic.session.exercisesPerCycle).message;
    const rest = s.warnings.filter((w) => w.message !== old);
    return n === s.pending.exercisesPerCycle ? rest : [countWarning(n, s.pending.exercisesPerCycle, true), ...rest];
  }

  /** The topic's session, or the create form's when it's in use. */
  const sessionOf = (topic: Topic, pending: PendingCreate | null, useFile: boolean): Topic['session'] =>
    pending && !useFile ? { exercisesPerCycle: pending.exercisesPerCycle, passScore: pending.passScore } : topic.session;

  const save = (topic: Topic, restore: string | null, pending: PendingCreate | null, useFile: boolean, fromDraft: boolean) =>
    guarded(async () => {
      const formUsed = !!pending && !useFile;
      const t = prepareForSave({ ...topic, session: sessionOf(topic, pending, useFile) });
      let name = restore ?? '';
      try {
        // Names read now, not when the preview opened, so a retry after a failed save gets a fresh one.
        name ||= fileNameFor(t.meta.title, (await api.listFiles()).map((f) => f.name));
        await api.saveFile(name, JSON.stringify(t, null, 2) + '\n');
      } catch (e) {
        // Stay on the preview so the user can try again or go back.
        if (screen.kind === 'ready') screen = { ...screen, message: `Couldn't save: ${e}` };
        return;
      }
      if (fromDraft) await api.deleteDraft().catch(console.error);
      if (formUsed) await api.clearPending().catch(console.error);
      screen = { kind: 'saved', name, title: t.meta.title };
    });

  const study = (name: string) =>
    guarded(async () => {
      await api.study(name);
      await api.openLibrary();
    });

  const saveSeries = (s: Extract<Screen, { kind: 'series-ready' }>) =>
    guarded(async () => {
      const formUsed = !!s.pending && !s.useFile;
      // Fresh names: a file may have landed in the folder since the preview (or a failed try).
      const names = (await api.listFiles()).map((f) => f.name);
      const files = planSeriesSave(s.parts.map((p) => p.topic), sessionOf(s.parts[0].topic, s.pending, s.useFile), names);
      try {
        await api.saveFiles(files);
      } catch (e) {
        if (screen.kind === 'series-ready') screen = { ...screen, message: `Couldn't save: ${e}` };
        return;
      }
      await api.deleteDraft();
      if (formUsed) await api.clearPending().catch(console.error);
      screen = { kind: 'series-saved', names: files.map((f) => f.name), title: seriesTitle(s.parts.map((p) => p.topic.meta.title)) };
    });

  const discardSeries = (block: Record<string, unknown>) =>
    guarded(async () => {
      await api.deleteDraft();
      await take(JSON.stringify(block), null);
    });

  const replace = (s: Extract<Screen, { kind: 'series' }>) =>
    guarded(async () => {
      if (s.ask) await seriesStep(replacePart(s.draft, s.ask.part, s.ask.block));
    });

  const openLibrary = () => guarded(() => api.openLibrary());
  const restart = () => guarded(resume);
</script>

<svelte:window {onpaste} />

<section class="import">
  {#if step > 0 && screen.kind !== 'loading'}
    <div class="steps" aria-label="Steps">
      <span class:on={step === 1}>1 Paste</span><span class:on={step === 2}>2 Check</span><span class:on={step === 3}>3 Save</span>
    </div>
  {/if}

  {#if screen.kind === 'paste'}
    {#if screen.message}<p class="error">{screen.message}</p>{/if}
    <div class="drop">
      <p>Paste the AI chat's whole answer,<br />or drop a topic file here (.json or .moyu)</p>
      <div class="tools">
        <button type="button" class="primary" onclick={pasteClipboard}>Paste from clipboard</button>
        <button type="button" onclick={openFile}>Open file…</button>
      </div>
      <p class="muted">Extra text is fine. Moyu finds the topic and checks it.</p>
    </div>
  {:else if screen.kind === 'more'}
    {@const s = screen}
    <div class="card">
      <span class="ok">✓ Answer {s.draft.replies} received</span> — {plural(s.exercises, 'exercise')} so far.
      <p class="small">The topic is long, so it comes in several answers. Type <b>next</b> in the chat and paste its next answer.</p>
    </div>
    {#if s.message}<p class="error">{s.message}</p>{/if}
    {#if s.resend}
      {@const prompt = s.resend}
      <div class="tools">
        <button type="button" onclick={() => copyFix(prompt)}>{copied ? 'Copied' : 'Copy fix request'}</button>
      </div>
    {/if}
    <div class="drop">
      <p>Paste answer {s.draft.replies + 1}</p>
      <div class="tools">
        <button type="button" class="primary" onclick={pasteClipboard}>Paste from clipboard</button>
        <button type="button" onclick={openFile}>Open file…</button>
      </div>
    </div>
    {#if confirmDiscard}
      <div class="tools">
        <span class="grow">Discard the answers so far?</span>
        <button type="button" class="primary" onclick={discardDraft}>Yes</button>
        <button type="button" onclick={() => (confirmDiscard = false)}>Cancel</button>
      </div>
    {:else}
      <div class="tools">
        <span class="grow muted">Kept if you close the panel.</span>
        <button type="button" onclick={() => (confirmDiscard = true)}>Discard</button>
      </div>
    {/if}
  {:else if screen.kind === 'ask'}
    {@const s = screen}
    <div class="card">
      <p>You're in the middle of “{s.title}”. Discard it and use the new topic?</p>
      <div class="tools">
        <button type="button" class="primary" onclick={() => replaceDraft(s.text)}>Discard it</button>
        <button type="button" onclick={() => keepWaiting(s.draft)}>Keep waiting</button>
      </div>
    </div>
  {:else if screen.kind === 'problems'}
    {@const s = screen}
    <div>
      <b>{s.title ?? "The answer couldn't be read"}</b>
      <p class="error">{plural(s.errors.length, 'problem')}. The AI chat can fix {s.errors.length === 1 ? 'it' : 'them'}.</p>
    </div>
    <ul class="errors">
      {#each s.errors as e, i (i)}<li>{formatIssue(e)}</li>{/each}
    </ul>
    <ol class="card small">
      <li>Copy the fix request.</li>
      <li>Paste it into the same chat and send.</li>
      <li>Paste the new answer here.</li>
    </ol>
    <div class="tools">
      <button type="button" class="primary" onclick={() => copyFix(s.fixPrompt)}>{copied ? 'Copied' : 'Copy fix request'}</button>
      <button type="button" onclick={restart}>Paste new answer</button>
    </div>
  {:else if screen.kind === 'ready'}
    {@const s = screen}
    {@const f = previewFacts(s.topic)}
    {@const m = s.topic.meta}
    {@const session = sessionOf(s.topic, s.pending, s.useFile)}
    {@const warnings = warningsFor(s)}
    <div class="card">
      {#if s.shared}<p class="shared">Shared topic</p>{/if}
      <b>{m.title}</b>
      {#if m.description}<p class="muted">{m.description}</p>{/if}
      <p class="muted">
        {[m.level, `explained in ${m.uiLanguage}`, m.targetLanguage && `learning ${m.targetLanguage}`].filter(Boolean).join(' · ')}
      </p>
      <p class="small">
        {plural(s.topic.exercises.length, 'exercise')}: {f.counts.map(([t, n]) => `${n} ${TYPE_NAMES[t] ?? t}`).join(' · ')}{f.offline ? ' · works offline' : ''}
      </p>
      {#if m.sources?.length}<p class="muted">Sources: {m.sources.join('; ')}</p>{/if}
      {#each allWarnings ? warnings : warnings.slice(0, MAX_WARNINGS) as w, i (i)}<p class="warn">⚠ {formatIssue(w)}</p>{/each}
      {#if warnings.length > MAX_WARNINGS}
        <button type="button" class="link" onclick={() => (allWarnings = !allWarnings)}>
          {allWarnings ? 'Show fewer' : `+${warnings.length - MAX_WARNINGS} more`}
        </button>
      {/if}
      {#if s.restore && !s.duplicate && s.shared?.match.kind !== 'version'}<p class="ok small">Back in your library: its progress and results come back.</p>{/if}
      {#if f.sample}<p class="sample"><b>Sample:</b> <span>{f.sample}</span></p>{/if}
      <p class="muted">
        Pass score {Math.round(session.passScore * 100)}% · {session.exercisesPerCycle} exercises before the exam{s.pending && !s.useFile ? ' — from your form' : ''}
        {#if s.pending}
          · <button type="button" class="link inline" onclick={() => (screen = { ...s, useFile: !s.useFile })}>
            {s.useFile ? "Use your form's values" : "Use the file's values"}
          </button>
        {/if}
      </p>
    </div>
    <div class="tools">
      {#if s.duplicate}
        <span class="ok grow">Already in your library</span>
        <button type="button" onclick={openLibrary}>Open library</button>
      {:else if s.shared?.match.kind === 'version'}
        <span class="warn grow">You have another version of this topic</span>
        <button type="button" class="primary" onclick={() => saveShared('replace')}>Replace</button>
        <button type="button" onclick={() => saveShared('keep-both')}>Keep both</button>
      {:else if s.shared}
        <button type="button" class="primary" onclick={() => saveShared('new')}>Save to library</button>
      {:else}
        <button type="button" class="primary" onclick={() => save(s.topic, s.restore, s.pending, s.useFile, !!s.fromDraft)}>Save to library</button>
      {/if}
      <button type="button" onclick={restart}>Back</button>
    </div>
    {#if s.message}<p class="error">{s.message}</p>{/if}
  {:else if screen.kind === 'series'}
    {@const s = screen}
    <SeriesCollect
      draft={s.draft} notes={s.notes} ask={s.ask} resend={s.resend} single={!!s.single} fixing={s.fixing} {copied}
      onpaste={pasteClipboard} onopen={openFile} ondiscard={discardDraft} oncopy={copyFix}
      onfix={(part) => (screen = { ...s, fixing: part })}
      onreplace={() => replace(s)}
      onkeep={() => (screen = collecting(s.draft))}
      onpreview={() => guarded(() => seriesStep(seriesStepFor(s.draft)))}
      ondiscardseries={() => s.single && discardSeries(s.single)}
    />
  {:else if screen.kind === 'series-ready'}
    {@const s = screen}
    {@const session = sessionOf(s.parts[0].topic, s.pending, s.useFile)}
    <div class="card">
      {#if s.shared}<p class="shared">Shared topic</p>{/if}
      <SeriesPreview parts={s.parts} typeNames={TYPE_NAMES} />
      <p class="muted">
        Pass score {Math.round(session.passScore * 100)}% · {session.exercisesPerCycle} exercises before the exam{s.pending && !s.useFile ? ' — from your form' : ''}
        {#if s.pending}
          · <button type="button" class="link inline" onclick={() => (screen = { ...s, useFile: !s.useFile })}>
            {s.useFile ? "Use your form's values" : "Use the file's values"}
          </button>
        {/if}
      </p>
    </div>
    <div class="tools">
      {#if s.duplicate}
        <span class="ok grow">Already in your library</span>
        <button type="button" onclick={openLibrary}>Open library</button>
      {:else if s.shared?.match.kind === 'version'}
        <span class="warn grow">You have another version of this series</span>
        <button type="button" class="primary" onclick={() => saveShared('replace')}>Replace</button>
        <button type="button" onclick={() => saveShared('keep-both')}>Keep both</button>
      {:else if s.shared}
        <button type="button" class="primary" onclick={() => saveShared('new')}>Save series to library</button>
      {:else}
        <button type="button" class="primary" onclick={() => saveSeries(s)}>Save series to library</button>
      {/if}
      <button type="button" onclick={() => (s.draft ? (screen = collecting(s.draft)) : restart())}>Back</button>
    </div>
    {#if s.message}<p class="error">{s.message}</p>{/if}
  {:else if screen.kind === 'series-saved'}
    {@const s = screen}
    <div class="card"><span class="ok">✓ Series saved · {s.names.length} parts</span></div>
    <div class="tools">
      {#if onsaved}
        <button type="button" class="primary" onclick={() => onsaved(s.names[0], s.title)}>Continue</button>
      {:else}
        <button type="button" class="primary" onclick={() => study(s.names[0])}>Study part 1</button>
        <button type="button" onclick={openLibrary}>Open library</button>
      {/if}
      <button type="button" onclick={restart}>Import another</button>
    </div>
  {:else if screen.kind === 'saved'}
    {@const s = screen}
    <div class="card"><span class="ok">✓ Saved to your library</span><br /><b>{s.title}</b></div>
    <div class="tools">
      {#if onsaved}
        <button type="button" class="primary" onclick={() => onsaved(s.name, s.title)}>Continue</button>
      {:else}
        <button type="button" class="primary" onclick={() => study(s.name)}>Study this</button>
        <button type="button" onclick={openLibrary}>Open library</button>
      {/if}
      <button type="button" onclick={restart}>Import another</button>
    </div>
  {/if}
</section>

<style>
  .import {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 380px;
  }
  .steps {
    display: flex;
    gap: 6px;
    font-size: 11px;
  }
  .steps span {
    padding: 1px 7px;
    border-radius: 6px;
    background: rgba(43, 33, 64, 0.08);
  }
  .steps span.on {
    background: #6b4fb3;
    color: white;
  }
  .drop {
    flex: 1;
    min-height: 180px;
    border: 2px dashed rgba(107, 79, 179, 0.45);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    text-align: center;
    padding: 12px;
    background: white;
  }
  .card {
    padding: 10px 12px;
    border-radius: 10px;
    background: white;
    box-shadow: inset 0 0 0 1px rgba(43, 33, 64, 0.12);
  }
  ol.card {
    margin: 0;
    padding-left: 30px;
  }
  .tools {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  p {
    margin: 4px 0 0;
  }
  .drop p {
    margin: 0;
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
  button.link {
    padding: 0;
    margin-top: 4px;
    background: none;
    color: #6b4fb3;
    font-size: 12px;
    text-decoration: underline;
  }
  button.link.inline {
    margin-top: 0;
    font-size: inherit;
  }
  button.primary {
    background: #6b4fb3;
    color: white;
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
  .errors {
    margin: 0;
    padding-left: 18px;
    color: #b0303a;
    font-size: 12px;
  }
  .warn {
    color: #8a5a00;
    font-size: 12px;
  }
  .shared {
    margin: 0 0 4px;
    font-size: 11px;
    font-weight: 600;
    color: #6b4fb3;
  }
  .sample {
    font-size: 12px;
    background: #f3effb;
    border-radius: 8px;
    padding: 6px 8px;
    margin-top: 6px;
  }
</style>
