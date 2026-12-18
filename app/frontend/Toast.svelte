<script>
  import { appState, toast } from './state.svelte.js';
  import Icon from './Icon.svelte';
  let { notice } = $props();
  let element;
  let paused = $state(false);

  function dismiss() {
    if (appState.notice === notice) appState.notice = null;
  }
  $effect(() => {
    if (paused) return;
    const timer = setTimeout(dismiss, notice.undo ? 9000 : 4500);
    return () => clearTimeout(timer);
  });
  async function undo() {
    const action = notice.undo;
    dismiss();
    try {
      await action();
    } catch (error) {
      toast(error.message);
    }
  }
  function shortcut(event) {
    if (
      !notice.undo ||
      event.defaultPrevented ||
      event.key !== 'z' ||
      !(event.metaKey || event.ctrlKey) ||
      event.shiftKey ||
      event.altKey ||
      event.target.closest('input, textarea, select, [contenteditable], dialog') ||
      document.querySelector('dialog[open]')
    )
      return;
    event.preventDefault();
    undo();
  }
</script>

<svelte:window onkeydown={shortcut} />
<div
  class="spa-toast"
  role="status"
  bind:this={element}
  onpointerenter={(e) => {
    if (e.pointerType === 'mouse') paused = true;
  }}
  onpointerleave={() => (paused = element.contains(document.activeElement))}
  onfocusin={() => (paused = true)}
  onfocusout={() => (paused = false)}
>
  <span>{notice.message}</span>
  {#if notice.undo}
    <button class="toast-undo" aria-keyshortcuts="Control+Z Meta+Z" onclick={undo}>
      <Icon name="arrow-uturn-left" size={16} />Undo
    </button>
  {/if}
  <button aria-label="Dismiss" onclick={dismiss}><Icon name="close" size={18} /></button>
</div>
