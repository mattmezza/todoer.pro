<script>
  import { onMount } from 'svelte';
  import { captureToday } from '../../assets/capture-dates.mjs';
  import { parseCapture } from '../../assets/smart-capture-parser.mjs';
  import { appState } from '../state.svelte.js';
  import FormActions from '../FormActions.svelte';
  import { autosize, formKeys, revealComposer } from '../forms.js';
  import Icon from '../Icon.svelte';
  import MarkdownTools from './MarkdownTools.svelte';
  import Notation from './Notation.svelte';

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
    field = 'title',
    conflict = false,
    onresolve,
    ondiscard,
    error = '',
  } = $props();
  const uid = $props.id();
  let nameInput = $state();
  let tools;
  let descriptionInput = $state();
  let showTitle = $derived(section || field === 'title');
  let showDescription = $derived(section || field === 'description');
  let interpretation = $derived(
    !section &&
      showTitle &&
      !!title.trim() &&
      title !== originalTitle &&
      parseCapture(title, { now: captureToday(appState.session?.prefs?.timezone) }),
  );

  onMount(() => {
    if (!showTitle) descriptionInput.focus();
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
  data-edit-field={section ? undefined : field}
  data-brief-form={full || undefined}
  data-section-create={(section && creating) || undefined}
  {onsubmit}
  onkeydown={shortcut}
>
  <div class="composer-body">
    {#if showTitle}
      <textarea
        class="composer-title"
        name="title"
        aria-describedby={section ? undefined : `${uid}-interpretation`}
        aria-label={section ? 'Section name' : 'Task title'}
        placeholder={section ? 'Section name' : 'Task name'}
        rows="1"
        autocorrect={section ? undefined : 'on'}
        spellcheck={section ? undefined : true}
        required
        maxlength="500"
        readonly={busy}
        bind:this={nameInput}
        bind:value={title}
        use:autosize={title}></textarea>
    {/if}
    {#if showDescription}
      <textarea
        class="composer-description"
        name="description"
        aria-label={section ? 'Section description' : 'Task description'}
        placeholder={section ? 'Description (optional)' : 'Add context, links or notes…'}
        rows="2"
        autocorrect={section ? undefined : 'on'}
        spellcheck={section ? undefined : true}
        maxlength="100000"
        readonly={busy}
        bind:this={descriptionInput}
        bind:value={description}
        use:autosize={description}></textarea>
    {/if}
    {#if !section && showTitle}
      <Notation
        id={`${uid}-interpretation`}
        input={nameInput}
        parsed={interpretation}
        bind:literal
        {busy}
      />
    {/if}
  </div>
  {#if showDescription}
    <MarkdownTools
      bind:this={tools}
      input={descriptionInput}
      bind:value={description}
      {busy}
    />
  {/if}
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
      disabled={showTitle && !title.trim()}
      {oncancel}
      submitLabel={creating ? 'Add section' : 'Save'}
    />
  </div>
</form>
