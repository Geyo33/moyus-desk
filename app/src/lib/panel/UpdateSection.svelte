<script lang="ts">
  // Settings: updates, the version, and links to the source and the licenses. The companion window
  // owns the state; this shows what it sends and never changes anything by itself.
  import type { UpdateAction, UpdateStatus } from '$lib/panel/protocol';

  type Props = {
    status: UpdateStatus;
    onaction: (a: UpdateAction) => void;
    onopen: (what: 'notes' | 'source' | 'licenses') => void;
  };
  let { status, onaction, onopen }: Props = $props();

  const working = $derived(status.phase === 'checking' || status.phase === 'downloading' || status.phase === 'installing');
  const message = $derived.by(() => {
    switch (status.phase) {
      case 'idle': return '';
      case 'checking': return 'Checking…';
      case 'latest': return 'You have the latest version.';
      case 'check-failed': return "Couldn't check for updates. Try again later.";
      case 'downloading': return `Downloading… ${status.pct}%`;
      case 'installing': return 'Moyu will close and come back in a moment.';
      case 'busy': return 'Finish what you have open, or let the exam end, then click Install again.';
      case 'download-failed': return "The download didn't work. Try again.";
      case 'bad-update': return "This update didn't pass its safety check, so it wasn't installed.";
      case 'install-failed': return "Couldn't start the installer. Try again.";
    }
  });
  const failed = $derived(['check-failed', 'download-failed', 'bad-update', 'install-failed'].includes(status.phase));

  /** The box goes back to the known value until the companion confirms the new one. */
  function setWeekly(box: HTMLInputElement) {
    const on = box.checked;
    box.checked = status.weekly;
    onaction({ kind: 'weekly', on });
  }
</script>

<section class="updates" aria-label="Updates">
  {#if status.found}
    <div class="row found">
      <span><b>Version {status.found} is out.</b> <button type="button" class="link" onclick={() => onopen('notes')}>What's new</button></span>
      <button type="button" class="primary" disabled={working} onclick={() => onaction({ kind: 'install' })}>Install and restart</button>
    </div>
  {/if}
  <div class="row">
    <label>
      <input type="checkbox" checked={status.weekly} disabled={!status.supported} onchange={(e) => setWeekly(e.currentTarget)} />
      <span>Check for updates every week</span>
    </label>
    <button type="button" disabled={!status.supported || working} onclick={() => onaction({ kind: 'check' })}>Check now</button>
  </div>
  {#if !status.supported}<p class="note">Release builds only</p>{/if}
  <p class="message" class:failed role="status">{message}</p>
  <p class="about">
    <span>Moyu's Desk {status.version}</span>
    · <button type="button" class="link" onclick={() => onopen('source')}>Source code</button>
    · <button type="button" class="link" onclick={() => onopen('licenses')}>Licenses</button>
  </p>
</section>

<style>
  .updates {
    display: flex;
    flex-direction: column;
    gap: 6px;
    border: 1px solid rgba(43, 33, 64, 0.2);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  button {
    font: inherit;
    white-space: nowrap;
  }
  .primary {
    border: none;
    border-radius: 8px;
    padding: 5px 10px;
    background: #6d5bd0;
    color: white;
    cursor: pointer;
  }
  .primary:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .link {
    border: none;
    background: none;
    padding: 0;
    color: #6d5bd0;
    text-decoration: underline;
    cursor: pointer;
  }
  p {
    margin: 0;
  }
  .message:empty {
    display: none;
  }
  .message.failed {
    color: #b0303a;
  }
  .note,
  .about {
    font-size: 11.5px;
    opacity: 0.85;
  }
</style>
