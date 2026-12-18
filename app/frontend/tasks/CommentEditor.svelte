<script>
  import FormActions from '../FormActions.svelte';
  import MarkdownTools from './MarkdownTools.svelte';
  import Icon from '../Icon.svelte';
  import { autosize, formKeys, revealComposer } from '../forms.js';

  let {
    value = $bindable(''),
    input = $bindable(),
    editing = false,
    busy = false,
    blocked = false,
    onsubmit,
    oncancel,
    onattach,
    attaching = false,
    children,
  } = $props();

  let tools;

  function shortcuts(event) {
    tools?.shortcut(event);
    if (!event.defaultPrevented) formKeys(event, oncancel);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (shortcuts apply to the entire form) -->
<form
  use:revealComposer
  class="composer discussion-editor"
  data-comment-form={editing || undefined}
  data-new-comment={!editing || undefined}
  {onsubmit}
  onkeydown={shortcuts}
>
  <MarkdownTools bind:this={tools} {input} bind:value {busy} />
  <div class="composer-body">
    <textarea
      class="composer-description"
      aria-label={editing ? 'Edit comment' : 'Add a comment'}
      data-new-comment-input={!editing || undefined}
      placeholder="Write a comment…"
      bind:this={input}
      bind:value
      use:autosize={value}
      readonly={busy}
      required
      rows="3"
      maxlength="100000"></textarea>
    {@render children?.()}
  </div>
  <div class="composer-footer">
    {#if onattach}
      <button
        type="button"
        class="quiet comment-attach"
        data-comment-attach
        aria-label="Attach file to comment"
        title="Attach file to comment · Up to 25 MiB"
        disabled={busy || attaching}
        onclick={onattach}
      >
        <Icon name="paperclip" size={18} />
      </button>
    {/if}
    <FormActions
      submitLabel={editing ? 'Edit' : 'Post'}
      busyLabel={editing ? 'Saving…' : 'Posting…'}
      {busy}
      disabled={blocked || !value.trim()}
      {oncancel}
    />
  </div>
</form>
