<script lang="ts">
  // Small line icons for library cards: share (arrow out of a tray) and more (⋯).
  let { name }: { name: 'share' | 'more' } = $props();
</script>

{#if name === 'share'}
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8 10V2.5M5 5.5l3-3 3 3" />
    <path d="M3 8.5v4a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-4" />
  </svg>
{:else}
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
    <circle cx="3" cy="8" r="1.5" />
    <circle cx="8" cy="8" r="1.5" />
    <circle cx="13" cy="8" r="1.5" />
  </svg>
{/if}
