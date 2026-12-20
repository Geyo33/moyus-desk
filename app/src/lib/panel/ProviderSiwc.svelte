<script lang="ts">
  // The Provider view's Sign in with ChatGPT part (core-spec § Provider layer). Removable with
  // src/lib/providers/siwc.ts and src-tauri/src/siwc. The UI never sees tokens, names or emails.
  import { onDestroy, onMount, untrack } from 'svelte';
  import { errorText } from '$lib/providers/errors';
  import type { SignInFailure, SiwcApi } from '$lib/providers/siwc';
  import { ProviderError, type ErrorKind, type ProviderConfig } from '$lib/providers/types';
  import type { Settings } from '$lib/settings';
  import type { ProviderApi } from './providerApi';

  type Props = {
    api: ProviderApi & { siwc: SiwcApi };
    settings: Settings;
    /** The provider config saved now (the view keeps it in step). */
    saved: ProviderConfig | null;
    noticeSeen: boolean;
    onsaved(cfg: ProviderConfig | null): void;
    onnoticeseen(): void;
    onswitch(c: 'api' | 'none'): void;
  };
  let { api, settings, saved, noticeSeen, onsaved, onnoticeseen, onswitch }: Props = $props();

  const PLAN = 'Sign in with ChatGPT needs a Plus or Pro plan.';
  const FAIL: Record<Exclude<SignInFailure, 'not_eligible' | 'cancelled'>, string> = {
    denied: 'Sign-in was cancelled or refused.',
    timeout: 'Sign-in timed out.',
    network: "Couldn't reach OpenAI.",
    failed: "Sign-in didn't complete. Try again.",
  };

  let phase = $state<'loading' | 'signed_out' | 'waiting' | 'not_eligible' | 'signed_in'>('loading');
  let failLine = $state('');
  let models = $state<string[]>([]);
  let model = $state('');
  let message = $state('');
  let testLine = $state('');
  let busy = $state(false);
  let testing = $state(false);
  let showNotice = $state(false);
  /** Last saved Sign in with ChatGPT model, read once. */
  const remembered = untrack(() => settings.providerModels.siwc);

  const savedSiwc = $derived(saved?.kind === 'siwc' ? saved : null);
  const canTest = $derived(phase === 'signed_in' && !testing && !busy && savedSiwc !== null && savedSiwc.model === model);

  /** This part was closed (another connection picked): a sign-in that ends later changes nothing. */
  let gone = false;
  onDestroy(() => {
    gone = true;
    if (phase === 'waiting') api.siwc.cancel().catch(console.error);
  });

  onMount(async () => {
    const s = await api.siwc.status();
    if (s === 'signed_in') await loadModels();
    else phase = 'signed_out';
  });

  /** Lists the account's models and picks one: the saved one, else the remembered one if listed, else the first. */
  async function loadModels() {
    try {
      const list = await api.siwc.listModels();
      const keep = savedSiwc?.model;
      models = keep && !list.includes(keep) ? [keep, ...list] : list;
      model = keep ?? (remembered && list.includes(remembered) ? remembered : (list[0] ?? ''));
      phase = 'signed_in';
    } catch (e) {
      const kind: ErrorKind = e instanceof ProviderError ? e.kind : 'network';
      if (kind === 'signed_out') {
        phase = 'signed_out';
        return;
      }
      phase = 'signed_in';
      message = `Couldn't list models: ${errorText(kind)}`;
    }
  }

  async function signIn() {
    failLine = '';
    message = '';
    phase = 'waiting';
    const r = await api.siwc.signIn();
    if (gone) return;
    if (r.ok) {
      // Saving the connected config again tells the companion to retry exams stopped by `signed_out`.
      if (savedSiwc) await api.setConfig(savedSiwc).catch(console.error);
      await loadModels();
    } else if (r.kind === 'not_eligible') {
      phase = 'not_eligible';
    } else {
      phase = 'signed_out';
      if (r.kind !== 'cancelled') failLine = FAIL[r.kind];
    }
  }

  async function cancel() {
    await api.siwc.cancel().catch(console.error);
  }

  async function run(f: () => Promise<void>) {
    busy = true;
    message = '';
    try {
      await f();
    } catch (e) {
      message = `Couldn't save: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }

  function onSave() {
    if (!model) {
      message = 'Pick a model first.';
      return;
    }
    if (!noticeSeen) {
      showNotice = true;
      return;
    }
    void save();
  }

  async function save() {
    showNotice = false;
    const cfg: ProviderConfig = { kind: 'siwc', model };
    await run(async () => {
      if (!noticeSeen) {
        await api.setNoticeSeen();
        onnoticeseen();
      }
      await api.setConfig(cfg);
      onsaved(cfg);
      await api.rememberModel('siwc', cfg.model);
      message = 'Saved.';
    });
  }

  async function signOut() {
    await run(async () => {
      await api.siwc.signOut();
      if (savedSiwc) {
        await api.setConfig(null);
        onsaved(null);
      }
      models = [];
      model = '';
      testLine = '';
      phase = 'signed_out';
      message = 'Signed out.';
    });
  }

  async function onTest() {
    if (!savedSiwc) return;
    testing = true;
    testLine = 'Testing…';
    let kind: ErrorKind | null;
    try {
      const r = await api.test(savedSiwc);
      kind = r.ok ? null : r.kind;
    } catch {
      kind = 'network';
    }
    testing = false;
    if (kind === 'signed_out') phase = 'signed_out';
    testLine = kind === null ? 'Works: the sample was graded.' : `Didn't work: ${errorText(kind)}`;
  }
</script>

<div class="siwc">
  {#if phase === 'loading'}
    <p>…</p>
  {:else if phase === 'signed_out'}
    {#if failLine}<p class="message">{failLine}</p>{/if}
    <button type="button" disabled={busy} onclick={signIn}>Sign in with ChatGPT</button>
    <p class="note">Needs a ChatGPT Plus or Pro plan. Grading counts toward your plan's usage (ChatGPT → Settings → Usage).</p>
  {:else if phase === 'waiting'}
    <div class="row">
      <span>Finish signing in in your browser…</span>
      <button type="button" onclick={cancel}>Cancel</button>
    </div>
  {:else if phase === 'not_eligible'}
    <p class="warn">{PLAN}</p>
    <div class="actions">
      <button type="button" onclick={() => onswitch('api')}>Use an API key</button>
      <button type="button" onclick={() => onswitch('none')}>Continue without</button>
      <button type="button" onclick={signIn}>Try again</button>
    </div>
    <p class="note">Without a provider, open exercises are left out until one is connected.</p>
  {:else}
    <div class="row">
      <span>Signed in with ChatGPT</span>
      <button type="button" disabled={busy} onclick={signOut}>Sign out</button>
    </div>
    <label>
      <span>Model</span>
      <select bind:value={model} disabled={busy} onchange={() => (message = '')}>
        {#each models as m (m)}<option value={m}>{m}</option>{/each}
      </select>
    </label>
    <div class="actions">
      <button type="button" disabled={busy} onclick={onSave}>Save</button>
      <button type="button" disabled={!canTest} onclick={onTest}>Test connection</button>
    </div>
    {#if testLine}<p class="message">{testLine}</p>{/if}
  {/if}
  {#if message}<p class="message">{message}</p>{/if}

  {#if showNotice}
    <div class="notice" role="dialog" aria-label="What is sent">
      <p>
        When an exam has written answers, Moyu sends them to OpenAI (your ChatGPT plan) for grading: the exercise texts,
        reference answers, rubric texts, your answers, and the topic's languages and level. Nothing else: no name, email or
        other topics.
      </p>
      <div class="actions">
        <button type="button" onclick={save}>OK, save</button>
        <button type="button" onclick={() => (showNotice = false)}>Cancel</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .siwc {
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
  select {
    width: 210px;
    font: inherit;
    padding: 3px 6px;
  }
  button {
    font: inherit;
  }
  .actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .note,
  .message,
  .warn {
    margin: 0;
  }
  .note {
    font-size: 12px;
    opacity: 0.8;
  }
  .warn {
    color: #8a4b00;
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
</style>
