<script>
  let { kind = 'spinner', label = 'Loading…', count = 4, compact = false } = $props();
</script>

{#snippet copy()}
  <span class="skeleton-copy">
    <span class="skeleton-line"></span><span class="skeleton-line skeleton-line-short"
    ></span>
  </span>
{/snippet}

<div
  role="status"
  aria-label={label}
  class="loading-placeholder"
  class:compact
  class:skeleton-spinner={kind === 'spinner'}
>
  {#if kind === 'calendar'}
    <div class="skeleton-calendar" aria-hidden="true">
      {#each Array(7) as _, i}
        <div class="skeleton-day">
          <span class="skeleton-line"></span>
          {#if i % 3 !== 1}<div class="skeleton-calendar-slot">{@render copy()}</div>{/if}
        </div>
      {/each}
    </div>
  {:else if kind === 'form'}
    {#each Array(3) as _}
      <div class="skeleton-field">
        <span class="skeleton-line skeleton-line-label"></span>
        <div class="skeleton-input"><span class="skeleton-line"></span></div>
      </div>
    {/each}
    <span class="skeleton-action"></span>
  {:else if kind === 'rows' || kind === 'task'}
    {#if kind === 'task'}<span class="skeleton-line skeleton-title"
      ></span>{@render copy()}
    {:else}
      {#each Array(count) as _}
        <div class="skeleton-row">
          <span class="skeleton-icon"></span>{@render copy()}
        </div>
      {/each}
    {/if}
  {:else}
    <span class="loading-spinner" aria-hidden="true"></span>
  {/if}
</div>
