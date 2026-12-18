<script>
  import Loading from '../Loading.svelte';
  let { status, kind = 'spinner' } = $props();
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
{:else if status.busy}
  <Loading {kind} compact label="Working…" />
{:else if status.message}
  <p role="status">{status.message}</p>
{/if}
