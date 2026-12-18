<script>
  let {
    open = $bindable(false),
    trigger,
    children,
    summary = {},
    ...attributes
  } = $props();
  let root, button;
  function close() {
    open = false;
    button.focus({ preventScroll: true });
  }
  $effect(() => {
    if (!open) return;
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    const outside = (event) => {
      if (!root.contains(event.target)) open = false;
    };
    document.addEventListener('pointerdown', outside, options);
    document.addEventListener('focusin', outside, options);
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      },
      options,
    );
    return () => events.abort();
  });
</script>

<details {...attributes} bind:open bind:this={root}>
  <summary {...summary} bind:this={button}>{@render trigger()}</summary>
  {@render children(close)}
</details>
