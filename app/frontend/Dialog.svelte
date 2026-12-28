<script>
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  let {
    title,
    onclose,
    children,
    variant = 'quick-dialog',
    customHeader = false,
    closeLabel = 'Close',
    ...attributes
  } = $props();
  let dialog;
  let pressedOutside = false;
  function dismiss() {
    if (!dialog.querySelector('.form-actions [aria-busy="true"]')) onclose();
  }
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
    const viewport = variant === 'capture-dialog' ? window.visualViewport : null;
    function fitViewport() {
      dialog.style.setProperty('--capture-height', `${viewport.height}px`);
      dialog.style.setProperty('--capture-offset', `${viewport.offsetTop}px`);
    }
    if (viewport) {
      fitViewport();
      viewport.addEventListener('resize', fitViewport);
      viewport.addEventListener('scroll', fitViewport);
    }
    dialog.showModal();
    return () => {
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      dialog.close();
    };
  });
</script>

<dialog
  {...attributes}
  class={['app-dialog', variant]}
  bind:this={dialog}
  aria-label={title}
  onpointerdown={(e) => (pressedOutside = outside(e))}
  onclick={(e) => {
    if (pressedOutside && outside(e)) dismiss();
    pressedOutside = false;
  }}
  oncancel={(e) => {
    e.preventDefault();
    dismiss();
  }}
>
  {#if !customHeader}
    <header class="dialog-heading">
      <h2>{title}</h2>
      <button type="button" aria-label={closeLabel} onclick={dismiss}>
        <Icon name="close" />
      </button>
    </header>
  {/if}
  {@render children()}
</dialog>
