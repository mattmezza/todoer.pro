<script>
  import { onMount } from 'svelte';
  import { captureToday } from '../../assets/capture-dates.mjs';
  import { parseCapture } from '../../assets/smart-capture-parser.mjs';
  import { appState } from '../state.svelte.js';
  import FormActions from '../FormActions.svelte';
  import { autosize, formKeys, revealComposer } from '../forms.js';
  import Icon from '../Icon.svelte';
  import MarkdownTools from './MarkdownTools.svelte';
  import { spanLabel } from './structured-edit.js';

  let {
    title = $bindable(),
    description = $bindable(),
    busy,
    onsubmit,
    oncancel,
    originalTitle,
    literal = $bindable(false),
    section = false,
    creating = false,
    full = false,
    focus = 'title',
    conflict = false,
    onresolve,
    ondiscard,
    error = '',
  } = $props();
  let nameInput, tools;
  let descriptionInput = $state();
  let interpretation = $derived(
    !section &&
      title !== originalTitle &&
      parseCapture(title, { now: captureToday(appState.session?.prefs?.timezone) }),
  );

  onMount(() => {
    if (focus === 'description') descriptionInput.focus();
    else {
      nameInput.focus();
      if (!full) nameInput.select();
    }
  });

  function shortcut(event) {
    if (event.target === descriptionInput) tools?.shortcut(event);
    if (
      event.target === nameInput &&
      event.key === 'Enter' &&
      !event.isComposing &&
      !event.shiftKey
    ) {
      event.preventDefault();
      if (!event.repeat && !busy && title.trim()) event.currentTarget.requestSubmit();
    }
    formKeys(event, oncancel);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the editor handles its own submit and cancel keys) -->
<form
  use:revealComposer
  class="composer text-editor"
  class:inline-task-editor={!section && !full}
  data-brief-form={full || undefined}
  data-section-create={(section && creating) || undefined}
  {onsubmit}
  onkeydown={shortcut}
>
  <div class="composer-body">
    <textarea
      class="composer-title"
      name="title"
      aria-label={section ? 'Section name' : 'Task title'}
      placeholder={section ? 'Section name' : 'Task name'}
      rows="1"
      required
      maxlength="500"
      readonly={busy}
      bind:this={nameInput}
      bind:value={title}
      use:autosize={title}></textarea>
    {#if interpretation && (interpretation.spans.length || interpretation.warnings.length)}
      <div class="editor-preview" aria-live="polite">
        {#if !literal}{#each interpretation.spans as span}<span class="inbox-tag">
              {spanLabel(span)}
            </span>{/each}
          {#each interpretation.warnings as warning}<span role="alert">
              {warning}
            </span>{/each}{/if}
        <button
          type="button"
          class="quiet"
          disabled={busy}
          onclick={() => (literal = !literal)}
        >
          {literal ? 'Interpret notation' : 'Use literal text'}
        </button>
      </div>
    {/if}
    <textarea
      class="composer-description"
      name="description"
      aria-label={section ? 'Section description' : 'Task description'}
      placeholder="Description (optional)"
      rows="2"
      maxlength="100000"
      readonly={busy}
      bind:this={descriptionInput}
      bind:value={description}
      use:autosize={description}></textarea>
  </div>
  <MarkdownTools
    bind:this={tools}
    input={descriptionInput}
    bind:value={description}
    {busy}
  />
  {#if conflict}
    <div class="draft-notice">
      This task changed while you were editing.
      <button type="button" disabled={busy} onclick={onresolve}>
        Use latest revision with my draft
      </button>
    </div>
  {/if}
  {#if error}<p class="task-row-error" role="alert">{error}</p>{/if}
  <div class="composer-footer">
    {#if ondiscard}
      <button
        type="button"
        class="quiet discard-draft"
        disabled={busy}
        aria-label="Discard draft"
        title="Discard draft"
        onclick={ondiscard}
      >
        <Icon name="trash" size={16} /><span>Discard draft</span>
      </button>
    {/if}
    <FormActions
      {busy}
      disabled={!title.trim()}
      {oncancel}
      submitLabel={creating ? 'Add section' : full ? 'Save changes' : 'Save'}
    />
  </div>
</form>
