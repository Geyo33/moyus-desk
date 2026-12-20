<script lang="ts">
  // Panel window: one view at a time, picked by ?view=. Opened by the Rust `open_panel` command.
  // Exercise and library views get their data from the companion window (handshake: we emit
  // `panel-ready`, it answers `panel-data`) and send the user's actions back.
  import { onMount } from 'svelte';
  import { emitTo, listen } from '@tauri-apps/api/event';
  import { installCrashLog } from '$lib/crashlog';
  import SettingsForm from '$lib/panel/SettingsForm.svelte';
  import ExerciseView from '$lib/panel/exercise/ExerciseView.svelte';
  import LibraryView from '$lib/panel/LibraryView.svelte';
  import ResultsView from '$lib/panel/ResultsView.svelte';
  import ProviderView from '$lib/panel/ProviderView.svelte';
  import WardrobeView from '$lib/panel/WardrobeView.svelte';
  import ImportView from '$lib/panel/ImportView.svelte';
  import { tauriImportApi, type ImportApi } from '$lib/panel/importApi';
  import { exportTopic, tauriShareApi } from '$lib/panel/shareApi';
  import CreateView from '$lib/panel/CreateView.svelte';
  import { tauriCreateApi, type CreateApi } from '$lib/panel/createApi';
  import type { ItemInfo } from '$lib/companion/items';
  import { tauriProviderApi, type ProviderApi } from '$lib/panel/providerApi';
  import { loadPresets, type Preset } from '$lib/providers/presets';
  import { invoke } from '@tauri-apps/api/core';
  import { EV, acceptsData, type ExerciseAction, type LibraryAction, type PanelData, type ResultsAction, type UpdateAction, type UpdateStatus, type WardrobeAction, type WelcomeAction } from '$lib/panel/protocol';
  import WelcomeView from '$lib/panel/WelcomeView.svelte';
  import { openDb, type Db } from '$lib/db/db';
  import { loadSettings, saveSetting, type Settings } from '$lib/settings';
  import { tauriAutostart } from '$lib/autostart';
  import { REPO_URL } from '$lib/config';
  import { openUrl } from '@tauri-apps/plugin-opener';

  // Uncaught errors go to the crash log (kind and code locations only).
  installCrashLog((kind, frames) => void invoke('log_crash', { kind, frames }).catch(() => {}));

  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') ?? '';
  /** Opened from the first-launch Welcome view: offer the way back. */
  const fromWelcome = params.get('back') === 'welcome';
  let settings = $state<Settings | null>(null);
  let data = $state<PanelData | null>(null);
  let provider = $state<{ presets: Preset[]; api: ProviderApi } | null>(null);
  let providerError = $state('');
  /** items.json, for Wardrobe thumbnails. */
  let items = $state<Record<string, ItemInfo>>({});
  let importApi = $state<ImportApi | null>(null);
  let createApi = $state<CreateApi | null>(null);
  /** What the companion says about updates. */
  let updates = $state<UpdateStatus | null>(null);
  let db: Db;
  /** Set when the view couldn't load; shown under the heading. */
  let loadError = $state('');
  let panelEl: HTMLElement | undefined = $state();

  onMount(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      // These views need no data from the companion; it only keeps track of what is open.
      if (view === 'settings' || view === 'import' || view === 'create' || view === 'provider') await emitTo('main', EV.ready, { view });
      if (view === 'settings') {
        // A known update goes to the top, so the form waits for the status, but not for long.
        let answered = () => {};
        const status = new Promise<void>((ok) => (answered = ok));
        unlisten = await listen<UpdateStatus>(EV.updateStatus, (e) => {
          updates = e.payload;
          answered();
        });
        onUpdate({ kind: 'hello' });
        db = await openDb();
        const s = await loadSettings(db);
        await Promise.race([status, new Promise((ok) => setTimeout(ok, 500))]);
        settings = s;
      } else if (view === 'import') {
        db = await openDb();
        importApi = tauriImportApi(db);
      } else if (view === 'create') {
        db = await openDb();
        settings = await loadSettings(db);
        createApi = tauriCreateApi(db);
      } else if (view === 'provider') {
        db = await openDb();
        settings = await loadSettings(db);
        try {
          const presets = await loadPresets();
          const api = tauriProviderApi(db, presets, { get: () => $state.snapshot(settings!), set: (s) => (settings = s) });
          provider = { presets, api };
        } catch (e) {
          providerError = "Couldn't read the provider list.";
          console.error(e);
        }
      } else if (view === 'exercise' || view === 'library' || view === 'results' || view === 'wardrobe' || view === 'welcome') {
        if (view === 'wardrobe')
          fetch('/sprites/items.json')
            .then((r) => r.json())
            .then((j) => (items = j))
            .catch(console.error);
        // Listen first, then ask, so the answer can't arrive before we listen.
        unlisten = await listen<PanelData>(EV.data, (e) => {
          if (acceptsData(view, e.payload)) {
            data = e.payload;
            shareMessage = null;
            // A new exam or exercise starts at the top; library data keeps the scroll (it comes after every action).
            if (e.payload.view === 'results' || e.payload.view === 'exercise') panelEl?.scrollTo({ top: 0 });
          }
        });
        await emitTo('main', EV.ready, { view });
      }
    })().catch((e) => {
      console.error(e);
      loadError = `Couldn't open this view: ${e instanceof Error ? e.message : String(e)}. Close the panel and try again.`;
    });
    return () => unlisten?.();
  });

  async function onchange<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (!settings) return;
    const v = await saveSetting(db, key, value);
    settings = { ...settings, [key]: v };
    // The companion window owns the live state; tell it.
    await emitTo('main', 'settings-changed', $state.snapshot(settings));
  }

  const onExercise = (a: ExerciseAction) => emitTo('main', EV.exercise, a).catch(console.error);
  /** Share… runs here (the panel owns the Save dialog); its message shows until the next action or library data. */
  let shareMessage = $state<{ text: string; ok: boolean } | null>(null);
  let sharing = false;
  async function share(a: Extract<LibraryAction, { kind: 'share' | 'share-series' }>) {
    if (sharing) return;
    sharing = true;
    try {
      const m = await exportTopic(tauriShareApi(), a);
      if (m) shareMessage = m;
    } catch (e) {
      console.error(e);
      shareMessage = { text: `Couldn't share: ${e}`, ok: false };
    } finally {
      sharing = false;
    }
  }
  function onLibrary(a: LibraryAction) {
    shareMessage = null;
    if (a.kind === 'share' || a.kind === 'share-series') return void share(a);
    emitTo('main', EV.library, a).catch(console.error);
  }
  const onResults = (a: ResultsAction) => emitTo('main', EV.results, a).catch(console.error);
  const onWardrobe = (a: WardrobeAction) => emitTo('main', EV.wardrobe, a).catch(console.error);
  const onWelcome = (a: WelcomeAction) => emitTo('main', EV.welcome, a).catch(console.error);
  const onUpdate = (a: UpdateAction) => emitTo('main', EV.updateAction, a).catch(console.error);
  function openAbout(what: 'notes' | 'source' | 'licenses') {
    const done =
      what === 'licenses' ? invoke('open_notices')
      : openUrl(what === 'notes' && updates?.found ? `${REPO_URL}/releases/tag/v${updates.found}` : REPO_URL);
    done.catch(() => console.error(`couldn't open: ${what}`));
  }
  const backToWelcome = () => invoke('open_panel', { view: 'welcome' }).catch(console.error);
</script>

<main class="panel" bind:this={panelEl}>
  {#if fromWelcome}<button type="button" class="back-link" onclick={backToWelcome}>← Back to welcome</button>{/if}
  {#if view === 'settings'}
    <h1>Settings</h1>
    {#if settings}
      <SettingsForm
        {settings}
        dev={import.meta.env.DEV}
        {onchange}
        autostart={tauriAutostart(import.meta.env.DEV)}
        update={updates ? { status: updates, onaction: onUpdate, onopen: openAbout } : undefined}
        onprovider={() => invoke('open_panel', { view: 'provider' }).catch(console.error)}
      />
    {/if}
  {:else if view === 'provider'}
    <h1>Provider</h1>
    {#if settings && provider}
      <ProviderView presets={provider.presets} {settings} api={provider.api} />
    {:else if providerError}
      <p>{providerError}</p>
    {/if}
  {:else if view === 'import'}
    <h1>Import a topic</h1>
    {#if importApi}
      <ImportView api={importApi} onsaved={fromWelcome ? (source, title) => onWelcome({ kind: 'saved', source, title }) : undefined} />
    {/if}
  {:else if view === 'create'}
    <h1>Create a topic</h1>
    {#if settings && createApi}
      <CreateView saved={settings.createForm} pending={settings.pendingCreate} hasProvider={settings.provider !== null} api={createApi} />
    {/if}
  {:else if view === 'library'}
    <h1>Topics</h1>
    {#if data?.view === 'library'}
      <LibraryView entries={data.entries} draft={data.draft} message={shareMessage?.text ?? data.message}
        tone={shareMessage?.ok ? 'info' : 'error'} onaction={onLibrary} />
    {/if}
  {:else if view === 'results'}
    {#if data?.view === 'results'}
      <h1>{data.payload.topicTitle}</h1>
      {#key data}
        <ResultsView payload={data.payload} onaction={onResults} />
      {/key}
    {:else if data?.view === 'empty'}
      <p>{data.message}</p>
    {/if}
  {:else if view === 'welcome'}
    {#if data?.view === 'welcome'}
      <WelcomeView payload={data.payload} autostart={tauriAutostart(import.meta.env.DEV)} onaction={onWelcome} />
    {/if}
  {:else if view === 'wardrobe'}
    {#if data?.view === 'wardrobe'}
      <WardrobeView payload={data.payload} {items} onaction={onWardrobe} />
    {/if}
  {:else if view === 'exercise'}
    {#if data?.view === 'exercise'}
      <h1>{data.payload.topicTitle}</h1>
      {#key data}
        <ExerciseView payload={data.payload} onaction={onExercise} />
      {/key}
    {:else if data?.view === 'empty'}
      <p>{data.message}</p>
    {/if}
  {:else}
    <p>Nothing here yet</p>
  {/if}
  {#if loadError}<p class="load-error">{loadError}</p>{/if}
</main>

<style>
  .panel {
    position: absolute;
    inset: 0;
    overflow: auto;
    padding: 16px 20px;
    background: #faf7ff;
    color: #2b2140;
    font: 13px/1.4 'Segoe UI', system-ui, sans-serif;
    /* Long unbroken words (titles, answers) wrap instead of pushing buttons out of the panel. */
    overflow-wrap: anywhere;
  }
  .panel :global(button) {
    overflow-wrap: inherit;
  }
  /* On the title's line, right side: it adds no height (Import's view fills the panel). */
  .back-link {
    position: absolute;
    top: 18px;
    right: 20px;
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 12px;
    color: #6d5bd0;
    cursor: pointer;
  }
  .load-error {
    color: #b0303a;
  }
  h1 {
    font-size: 16px;
    margin: 0 0 14px;
  }
</style>
