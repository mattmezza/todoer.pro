<script>
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  let {
    title,
    onclose,
    children,
    variant = 'quick-dialog',
    customHeader = false,
    ...attributes
  } = $props();
  let dialog;
  let pressedOutside = false;
  function outside(event) {
    if (event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    );
  }
  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });
</script>

<dialog
  {...attributes}
  class={variant}
  class:app-dialog={variant !== 'search-omnibar'}
  bind:this={dialog}
  aria-label={title}
  onpointerdown={(e) => (pressedOutside = outside(e))}
  onclick={(e) => {
    if (pressedOutside && outside(e)) onclose();
    pressedOutside = false;
  }}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
>
  {#if !customHeader}
    <header class="dialog-heading">
      <h2>{title}</h2>
      <button type="button" aria-label="Close" onclick={onclose}>
        <Icon name="close" />
      </button>
    </header>
  {/if}
  {@render children()}
</dialog>
