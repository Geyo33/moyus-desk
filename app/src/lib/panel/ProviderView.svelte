<script lang="ts">
  // Provider settings: connection, service, key, model,
  // Save and Test connection. The key goes to Rust once and is never shown again.
  // Sign in with ChatGPT has its own part (ProviderSiwc), offered when `api.siwc` is set.
  import { errorText } from '$lib/providers/errors';
  import { ProviderError, type ErrorKind, type ProviderConfig } from '$lib/providers/types';
  import type { Preset } from '$lib/providers/presets';
  import type { Settings } from '$lib/settings';
  import type { ProviderApi } from './providerApi';
  import ProviderSiwc from './ProviderSiwc.svelte';
  import { onMount, untrack } from 'svelte';

  type Props = { presets: Preset[]; settings: Settings; api: ProviderApi };
  let { presets, settings, api }: Props = $props();

  /** The preset id of an API-key config; undefined for none or another kind. */
  function presetOf(cfg: ProviderConfig | null): string | undefined {
    return cfg?.kind === 'api' ? cfg.presetId : undefined;
  }

  const TOP_NOTE =
    "Moyu grades with the model you choose. It's tuned for top models (for example Claude Opus, GPT-6, Gemini Pro); smaller or local models may grade unfairly.";
  const BAD_URL = "That URL can't be used: it must start with https:// (http:// only for localhost)";

  // Initial values come from the props once; afterwards the form owns them.
  const start = untrack(() => ({
    cfg: settings.provider,
    seen: settings.providerNoticeSeen,
    models: settings.providerModels,
    // The connected service, else the one last saved, else the first.
    firstId: presetOf(settings.provider) ?? presets.find((p) => p.id === settings.providerPreset)?.id ?? presets[0]?.id ?? '',
  }));
  let savedCfg = $state<ProviderConfig | null>(start.cfg);
  let noticeSeen = $state(start.seen);
  /** Last saved model per preset id (no defaults: model names go stale). */
  let remembered = $state<Record<string, string>>({ ...start.models });
  type Connection = 'siwc' | 'api' | 'none';
  const siwcApi = untrack(() => api.siwc);
  let connection = $state<Connection>(start.cfg?.kind === 'siwc' ? (siwcApi ? 'siwc' : 'none') : start.cfg ? 'api' : 'none');
  let presetId = $state(start.firstId);
  let model = $state(modelFor(start.firstId));
  let baseUrlInput = $state('');
  let keyInput = $state('');
  let replacing = $state(false);
  let status = $state<{ baseUrl: string; keySaved: boolean } | null>(null);
  let dirty = $state(false);
  let showNotice = $state(false);
  let busy = $state(false);
  let message = $state('');
  let testLine = $state('');
  let testing = $state(false);
  let models = $state<string[]>([]);

  const preset = $derived(presets.find((p) => p.id === presetId));
  const keyField = $derived(!status?.keySaved || replacing);
  const canTest = $derived(
    connection === 'api' &&
      !dirty &&
      !testing &&
      presetOf(savedCfg) === presetId &&
      // A preset needs its key; a custom URL only needs its saved record (local servers run keyless).
      (preset?.baseUrl === null ? !!status : !!status?.keySaved),
  );
  const canList = $derived(!!status && (status.keySaved || preset?.baseUrl === null));

  /** The model shown for a preset: the saved config's, else the last one saved for it, else none. */
  function modelFor(id: string): string {
    return presetOf(savedCfg) === id ? savedCfg!.model : (remembered[id] ?? '');
  }

  /** Loads the saved record for the shown preset. A late answer for another preset is dropped. */
  async function loadStatus(id: string) {
    const s = await api.status(id).catch(() => null);
    if (id !== presetId) return;
    status = s;
    // A URL typed while the answer was on its way wins.
    if (preset?.baseUrl === null && baseUrlInput === '') baseUrlInput = s?.baseUrl ?? '';
  }
  onMount(() => void loadStatus(presetId));

  function changed() {
    dirty = true;
    message = '';
  }

  function pickPreset(id: string) {
    presetId = id;
    status = null;
    replacing = false;
    keyInput = '';
    baseUrlInput = '';
    models = [];
    testLine = '';
    model = modelFor(id);
    changed();
    loadStatus(id);
  }

  function pickConnection(c: Connection) {
    connection = c;
    changed();
  }

  function onSave() {
    message = '';
    if (connection === 'none') {
      void run(async () => {
        await api.setConfig(null);
        savedCfg = null;
        dirty = false;
        message = 'Saved.';
      });
      return;
    }
    if (!model.trim()) {
      // No model yet: store a new key (or a new custom URL) alone, so List models can run.
      // Never for the connected service: that would change its key or URL under the live config.
      const connected = presetOf(savedCfg) === presetId;
      const keyTyped = keyField && keyInput.trim() !== '';
      const url = baseUrlInput.trim();
      const urlTyped = preset?.baseUrl === null && url !== '' && url !== status?.baseUrl;
      if (!connected && (keyTyped || urlTyped)) void saveKeyOnly(keyTyped);
      else message = 'Pick a model first.';
      return;
    }
    if (!noticeSeen) {
      showNotice = true;
      return;
    }
    void saveApi();
  }

  async function saveApi() {
    showNotice = false;
    const p = preset;
    if (!p) return;
    const cfg: ProviderConfig = { kind: 'api', presetId: p.id, model: model.trim() };
    await run(async () => {
      const key = keyField && keyInput.trim() !== '' ? keyInput : null;
      const hadKey = !!status?.keySaved;
      const res = await api.save(p.id, p.baseUrl ?? baseUrlInput.trim(), p.authHeader ?? null, key);
      const dropped = hadKey && key === null && !res.keySaved;
      await api.rememberPreset(p.id);
      keyInput = '';
      replacing = false;
      status = { baseUrl: p.baseUrl ?? baseUrlInput.trim(), keySaved: res.keySaved };
      if (!noticeSeen) {
        await api.setNoticeSeen();
        noticeSeen = true;
      }
      await api.setConfig(cfg);
      savedCfg = cfg;
      await api.rememberModel(p.id, cfg.model);
      remembered = { ...remembered, [p.id]: cfg.model };
      model = cfg.model;
      dirty = false;
      message = dropped ? 'Saved. The key was removed because the URL changed.' : 'Saved.';
    });
  }

  /** Saves the key or custom URL without connecting; the config waits for a model. */
  async function saveKeyOnly(withKey: boolean) {
    const p = preset;
    if (!p) return;
    const baseUrl = p.baseUrl ?? baseUrlInput.trim();
    await run(async () => {
      const res = await api.save(p.id, baseUrl, p.authHeader ?? null, withKey ? keyInput : null);
      await api.rememberPreset(p.id);
      keyInput = '';
      replacing = false;
      status = { baseUrl, keySaved: res.keySaved };
      // dirty stays true: the model is still missing, so Test connection stays off.
      message = withKey ? 'Key saved. Now pick a model.' : 'URL saved. Now pick a model.';
    });
  }

  /** Runs one action with the buttons locked; a failure becomes a message. */
  async function run(f: () => Promise<void>) {
    busy = true;
    try {
      await f();
    } catch (e) {
      message = e === 'bad_url' ? BAD_URL : `Couldn't save: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }

  async function onForget() {
    await run(async () => {
      await api.forget(presetId);
      status = null;
      replacing = false;
      message = 'Key forgotten.';
    });
  }

  async function onList() {
    const id = presetId;
    busy = true;
    message = '';
    try {
      const list = await api.listModels({ kind: 'api', presetId: id, model: model.trim() || 'x' });
      if (id === presetId) models = list;
    } catch (e) {
      message = `Couldn't list models: ${errorText(e instanceof ProviderError ? e.kind : 'network')}`;
    } finally {
      busy = false;
    }
  }

  async function onTest() {
    if (!savedCfg) return;
    const id = presetId;
    testing = true;
    testLine = 'Testing…';
    let kind: ErrorKind | null;
    try {
      const r = await api.test(savedCfg);
      kind = r.ok ? null : r.kind;
    } catch {
      kind = 'network';
    }
    testing = false;
    if (id !== presetId) return; // the service changed while the test ran
    testLine = kind === null ? 'Works: the sample was graded.' : `Didn't work: ${errorText(kind)}`;
  }
</script>

<form class="provider" onsubmit={(e) => e.preventDefault()}>
  <fieldset>
    <legend>Connection</legend>
    {#if siwcApi}
      <label class="check">
        <input type="radio" name="connection" disabled={busy} checked={connection === 'siwc'} onchange={() => pickConnection('siwc')} />
        <span>Sign in with ChatGPT</span>
      </label>
    {/if}
    <label class="check">
      <input type="radio" name="connection" disabled={busy} checked={connection === 'api'} onchange={() => pickConnection('api')} />
      <span>API key</span>
    </label>
    <label class="check">
      <input type="radio" name="connection" disabled={busy} checked={connection === 'none'} onchange={() => pickConnection('none')} />
      <span>None</span>
    </label>
  </fieldset>

  {#if connection === 'siwc' && siwcApi}
    <ProviderSiwc
      api={{ ...api, siwc: siwcApi }}
      {settings}
      saved={savedCfg}
      {noticeSeen}
      onsaved={(cfg) => (savedCfg = cfg)}
      onnoticeseen={() => (noticeSeen = true)}
      onswitch={pickConnection} />
  {:else if connection === 'api'}
    <label>
      <span>Service</span>
      <select value={presetId} disabled={busy} onchange={(e) => pickPreset(e.currentTarget.value)}>
        {#each presets as p (p.id)}
          <option value={p.id}>{p.name}</option>
        {/each}
      </select>
    </label>

    {#if preset?.baseUrl === null}
      <label>
        <span>Base URL</span>
        <input type="url" placeholder="https://…/v1" bind:value={baseUrlInput} oninput={changed} />
      </label>
    {/if}

    {#if preset?.freeTier || preset?.dataNotice || preset?.keyUrl || preset?.modelsUrl}
      <div class="notes">
        {#if preset?.freeTier}<p>{preset.freeTier}</p>{/if}
        {#if preset?.dataNotice}<p class="warn">{preset.dataNotice}</p>{/if}
        {#if preset?.keyUrl}
          <button type="button" class="link" onclick={() => api.openUrl(preset!.keyUrl!).catch(console.error)}>Get a key</button>
        {/if}
        {#if preset?.modelsUrl}
          <button type="button" class="link" onclick={() => api.openUrl(preset!.modelsUrl!).catch(console.error)}>Model docs</button>
        {/if}
      </div>
    {/if}

    {#if keyField}
      <label>
        <span>API key</span>
        <input type="password" autocomplete="off" spellcheck="false" bind:value={keyInput} oninput={changed} />
      </label>
    {:else}
      <div class="row">
        <span>Key saved</span>
        <span>
          <button type="button" disabled={busy} onclick={() => (replacing = true)}>Replace</button>
          <button type="button" disabled={busy} onclick={onForget}>Forget key</button>
        </span>
      </div>
    {/if}

    <label>
      <span>Model</span>
      <input
        list="provider-models"
        autocomplete="off"
        spellcheck="false"
        placeholder="Pick from the list or type a model name"
        bind:value={model} oninput={changed} />
    </label>
    <datalist id="provider-models">
      {#each models as m (m)}<option value={m}></option>{/each}
    </datalist>
    {#if preset?.models}
      <button type="button" class="small" disabled={busy || !canList} onclick={onList}>List models</button>
    {/if}
    <p class="model-note">The list is only a help: check the provider's docs to make sure the model handles text and suits grading.</p>
  {/if}

  {#if connection !== 'siwc'}
    <div class="actions">
      <button type="button" disabled={busy} onclick={onSave}>Save</button>
      {#if connection === 'api'}
        <button type="button" disabled={!canTest} onclick={onTest}>Test connection</button>
      {/if}
    </div>
    {#if message}<p class="message">{message}</p>{/if}
  {/if}
  {#if connection === 'api' && testLine}<p class="message">{testLine}</p>{/if}

  {#if showNotice}
    <div class="notice" role="dialog" aria-label="What is sent">
      <p>
        When an exam has written answers, Moyu sends them to {preset?.name} for grading: the exercise texts, reference answers,
        rubric texts, your answers, and the topic's languages and level. Nothing else: no name, email or other topics.
      </p>
      <div class="actions">
        <button type="button" onclick={saveApi}>OK, save</button>
        <button type="button" onclick={() => (showNotice = false)}>Cancel</button>
      </div>
    </div>
  {/if}

  <p class="top-note">{TOP_NOTE}</p>
</form>

<style>
  .provider {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  label,
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  label.check {
    justify-content: flex-start;
  }
  fieldset {
    display: flex;
    gap: 16px;
    border: 1px solid rgba(43, 33, 64, 0.2);
    border-radius: 8px;
    padding: 6px 10px;
    margin: 0;
  }
  select,
  input[type='url'],
  input[type='password'],
  input[list] {
    width: 210px;
    font: inherit;
    padding: 3px 6px;
  }
  button {
    font: inherit;
  }
  .small {
    align-self: flex-end;
  }
  .notes p {
    margin: 0 0 4px;
    font-size: 12px;
  }
  .warn {
    color: #8a4b00;
  }
  .link {
    background: none;
    border: none;
    padding: 0;
    color: #4b3bb0;
    text-decoration: underline;
    cursor: pointer;
  }
  .model-note {
    margin: 0;
    font-size: 12px;
    opacity: 0.8;
  }
  .actions {
    display: flex;
    gap: 8px;
  }
  .message {
    margin: 0;
  }
  .notice {
    border: 1px solid rgba(43, 33, 64, 0.3);
    border-radius: 8px;
    padding: 8px 10px;
    background: #fff;
  }
  .notice p {
    margin: 0 0 8px;
  }
  .top-note {
    margin: 6px 0 0;
    font-size: 12px;
    opacity: 0.8;
  }
</style>
