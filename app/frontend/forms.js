// Let comboboxes, the IME and native pickers handle their own keystrokes first.
export function formKeys(event, cancel) {
  if (event.defaultPrevented || event.isComposing) return;
  const form = event.currentTarget;
  if (event.key === 'Escape' && cancel) {
    event.preventDefault();
    event.stopPropagation();
    if (!form.querySelector('button[type="submit"][aria-busy="true"]')) cancel();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (!event.repeat && !submit?.disabled) form.requestSubmit(submit || undefined);
  }
}

// Native field sizing follows layout and font changes. Fall back for older engines,
// including when a previously hidden editor is shown or a side panel changes width.
export function autosize(node) {
  if (CSS.supports('field-sizing', 'content')) return;
  let width;
  function resize() {
    node.style.height = 'auto';
    node.style.height = node.scrollHeight + node.offsetHeight - node.clientHeight + 'px';
  }
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return;
    width = entry.contentRect.width;
    resize();
  });
  observer.observe(node);
  return { update: resize, destroy: () => observer.disconnect() };
}

// Reveal the action row with the focused input, leaving room for the bottom bar.
export function revealComposer(form) {
  const frame = requestAnimationFrame(() => {
    if (form.closest('dialog') || !form.contains(document.activeElement)) return;
    const { height, bottom } = form.getBoundingClientRect();
    const room =
      (window.visualViewport?.height || innerHeight) - (innerWidth <= 640 ? 88 : 12);
    if (height < room && bottom > room) form.scrollIntoView({ block: 'nearest' });
  });
  return { destroy: () => cancelAnimationFrame(frame) };
}
