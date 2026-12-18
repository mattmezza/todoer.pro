<script>
  import Icon from '../Icon.svelte';
  let { input, value = $bindable(''), busy = false } = $props();

  const linkTarget = 'https://';
  const formats = [
    { name: 'Bold', icon: 'bold', before: '**', after: '**', key: 'b' },
    { name: 'Italic', icon: 'italic', before: '*', after: '*', key: 'i' },
    { name: 'Link', icon: 'link', before: '[', after: `](${linkTarget})`, key: 'k' },
    { name: 'Bulleted list', icon: 'list', before: '- ', block: true },
    { name: 'Quote', icon: 'quote', before: '> ', block: true },
    { name: 'Inline code', icon: 'code', before: '`', after: '`' },
  ];

  function format({ before, after = '', block, icon }) {
    if (!input || input.readOnly || input.disabled) return;
    let { selectionStart: start, selectionEnd: end } = input;
    if (block) start = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;

    const selected = value.slice(start, end);
    const replacement = block
      ? selected
          .split('\n')
          .map((line) => before + line)
          .join('\n')
      : before + (selected || (icon === 'link' ? 'link text' : '')) + after;
    if (value.length - selected.length + replacement.length > input.maxLength) return;

    input.focus();
    input.setSelectionRange(start, end);
    // Insertion through the editing command keeps the native undo history.
    if (!document.execCommand?.('insertText', false, replacement)) {
      input.setRangeText(replacement, start, end, 'end');
      value = input.value;
    }
    if (icon === 'link' && selected) {
      input.setSelectionRange(
        start + replacement.length - linkTarget.length - 1,
        start + replacement.length - 1,
      );
    } else if (!block) {
      input.setSelectionRange(
        start + before.length,
        start + replacement.length - after.length,
      );
    }
  }

  export function shortcut(event) {
    if (event.isComposing || busy) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const command = formats.find(({ key }) => key === event.key.toLowerCase());
      if (command) {
        event.preventDefault();
        event.stopPropagation();
        format(command);
      }
    }
  }
</script>

<div class="markdown-tools" role="group" aria-label="Markdown formatting">
  {#each formats as command (command.icon)}
    <button
      type="button"
      title={command.name}
      aria-label={command.name}
      disabled={busy}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => format(command)}
    >
      <Icon name={command.icon} size={16} />
    </button>
  {/each}
  <span class="markdown-format-hint" aria-hidden="true">Markdown</span>
</div>
