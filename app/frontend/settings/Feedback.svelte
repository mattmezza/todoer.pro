<script>
  let { status } = $props();
</script>

{#if status.error}
  <p role="alert" class="settings-error">
    {status.error}
    {#if status.signIn}
      <a href={'/signin?next=' + encodeURIComponent(location.pathname + location.search)}>
        Sign in again to continue
      </a>
    {/if}
  </p>
{:else}
  <p role="status" aria-live="polite">
    {status.message || (status.busy ? 'Working…' : '')}
  </p>
{/if}
