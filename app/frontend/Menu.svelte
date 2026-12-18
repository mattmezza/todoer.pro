<script>
  import Icon from './Icon.svelte';

  let {
    label,
    children,
    trigger,
    hideTrigger = false,
    open = $bindable(false),
    class: menuClass = 'entity-menu',
    triggerClass = '',
    panelClass = '',
    ...attributes
  } = $props();
  const id = $props.id();
  let root,
    button = $state();
  let popup = $state();
  let pointer = $state();
  let focusEnd = false;
  let returnTo;

  export function close(restore = true) {
    if (!open) return;
    open = false;
    if (restore) (returnTo || button)?.focus({ preventScroll: true });
  }

  export function showAt(event) {
    if (
      event.defaultPrevented ||
      event.target.closest('.menu-items, input, textarea, select, [contenteditable=true]')
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const { clientX, clientY } = event;
    const source = event.currentTarget;
    const control = event.target.closest('button, a, [tabindex]');
    returnTo = source.contains(control)
      ? control
      : button || source.querySelector('a, button') || source;
    // Keep keyboard menus attached to the focused control through focus scrolling.
    if (clientX || clientY) {
      const { top, left } = source.getBoundingClientRect();
      pointer = { source, top, left, x: clientX, y: clientY };
    } else pointer = null;
    focusEnd = false;
    open = true;
  }

  export function shortcut(event) {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))
      showAt(event);
  }

  function toggle(end = false) {
    if (open) return close();
    returnTo = button;
    pointer = null;
    focusEnd = end;
    open = true;
  }

  function controls() {
    return [...popup.querySelectorAll('button:enabled, a[href]')].filter(
      (el) => el.getClientRects().length,
    );
  }

  function position() {
    const rect = (returnTo || button || root).getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = popup;
    const below = pointer?.y ?? rect.bottom + 6;
    const above = (pointer?.y ?? rect.top - 6) - height;
    const left =
      pointer?.x ?? (returnTo && returnTo !== button ? rect.left : rect.right - width);
    const top = below + height > innerHeight - 10 && above >= 10 ? above : below;
    popup.style.left = Math.max(10, Math.min(left, innerWidth - width - 10)) + 'px';
    popup.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px';
  }

  function keyboard(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = controls();
      const current = items.indexOf(document.activeElement);
      const index =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
              items.length;
      items[index]?.focus();
    }
  }

  $effect(() => {
    if (!open || !popup) return;
    // Native top layer escapes clipping and stacking contexts in scrolling panels.
    const node = popup;
    node.showPopover();
    position();
    controls()
      .at(focusEnd ? -1 : 0)
      ?.focus({ preventScroll: true });
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    const outside = (event) => {
      if (!root.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', outside, options);
    document.addEventListener('focusin', outside, options);
    document.addEventListener('keydown', keyboard, options);
    document.addEventListener(
      'scroll',
      (e) => {
        if (node.contains(e.target)) return;
        if (pointer) {
          const rect = pointer.source.getBoundingClientRect();
          if (rect.top !== pointer.top || rect.left !== pointer.left) close(false);
          return;
        }
        const rect = (returnTo || button || root).getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > innerHeight) close(false);
        else position();
      },
      options,
    );
    window.addEventListener('resize', position, options);
    return () => events.abort();
  });
</script>

<div class={menuClass} data-open={open || undefined} bind:this={root}>
  {#if !hideTrigger}
    <button
      {...attributes}
      class={'menu-trigger ' + triggerClass}
      type="button"
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      bind:this={button}
      onclick={() => toggle()}
      onkeydown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          toggle(e.key === 'ArrowUp');
        }
      }}
    >
      {#if trigger}{@render trigger()}{:else}<Icon name="more" />{/if}
    </button>
  {/if}
  {#if open}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions (native buttons and links own activation) -->
    <div
      {id}
      popover="manual"
      role="group"
      aria-label={label}
      class={'menu-items action-popup ' + panelClass}
      bind:this={popup}
      onclick={(e) => {
        if (e.target.closest('button:enabled, a[href]')) close();
      }}
    >
      {@render children(close)}
    </div>
  {/if}
</div>
