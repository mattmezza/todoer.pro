<script>
  let {
    submitLabel,
    busy = false,
    busyLabel = 'Saving…',
    disabled = false,
    danger = false,
    oncancel,
    cancelLabel = 'Cancel',
    childCancel,
    children,
  } = $props();
</script>

<div class="form-actions">
  {@render children?.()}
  {#if oncancel}
    <button
      type="button"
      class="quiet"
      data-child-cancel={childCancel || undefined}
      disabled={busy}
      onclick={oncancel}
    >
      {cancelLabel}
    </button>
  {/if}
  <button
    type="submit"
    class="primary"
    class:danger
    aria-busy={busy}
    disabled={busy || disabled}
  >
    {#if busy}<span class="loading-spinner" aria-hidden="true"
      ></span>{busyLabel}{:else}{submitLabel}{/if}
  </button>
</div>
