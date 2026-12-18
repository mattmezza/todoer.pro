<script>
  import Loading from './Loading.svelte';

  let { load, loadingLabel, ...props } = $props();
</script>

{#await load()}
  <Loading kind="form" label={loadingLabel} />
{:then module}
  <module.default {...props} />
{:catch}
  <p role="alert">
    Could not load this form. Check your connection and reload the page.
    {#if props.onclose}<button type="button" onclick={props.onclose}>Close</button>{/if}
  </p>
{/await}
