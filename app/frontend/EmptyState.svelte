<script>
  import Icon from './Icon.svelte';
  let { icon, title, description, children, compact = false, inline = false } = $props();
</script>

{#if inline}
  <span class="muted inline-flex items-center gap-2 py-2 text-sm">
    <Icon name={icon} />{title}
  </span>
{:else}
  <div class={compact ? 'notification-empty' : 'empty planning-empty'}>
    <Icon name={icon} />
    {#if compact}
      <p>{title}</p>
      {#if description}<small>{description}</small>{/if}
    {:else}
      <h2>{title}</h2>
      {#if description}<p>{description}</p>{/if}
    {/if}
    {@render children?.()}
  </div>
{/if}
