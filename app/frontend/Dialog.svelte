<script>
  import { onMount } from 'svelte';
  let { title, onclose, children } = $props();
  let dialog;
  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });
</script>

<dialog
  class="quick-dialog"
  bind:this={dialog}
  aria-label={title}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
>
  <header class="flex justify-between gap-4 items-center mb-4">
    <h2>{title}</h2>
    <button type="button" aria-label="Close" onclick={onclose}>×</button>
  </header>
  {@render children()}
</dialog>
