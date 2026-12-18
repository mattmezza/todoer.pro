<script>
  import Icon from '../Icon.svelte';

  let { children, header, onclose, loading = false, docked = false } = $props();
</script>

<aside
  class="planning-detail-panel task-panel"
  class:task-settings-docked={docked}
  aria-label="Task details"
  aria-busy={loading}
>
  <div class="planning-detail-content">
    <header class="planning-detail-toolbar">
      {#if docked}<strong>Task details</strong>{/if}
      {@render header?.()}
      <button
        type="button"
        class="planning-detail-dismiss"
        aria-label="Close task details"
        onclick={onclose}
      >
        <Icon name={docked ? 'pin' : 'close'} size={16} />
      </button>
    </header>
    {@render children()}
  </div>
</aside>
