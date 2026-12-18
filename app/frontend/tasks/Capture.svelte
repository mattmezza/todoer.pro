<script>
  import { captureMetadata, spanLabel } from './structured-edit.js';
  import { tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import FormActions from '../FormActions.svelte';
  import { autosize, formKeys, revealComposer } from '../forms.js';
  import Icon from '../Icon.svelte';
  import MarkdownTools from './MarkdownTools.svelte';
  import { appState, toast } from '../state.svelte.js';
  import { queueCapture, syncCapture } from './capture-queue.js';
  import { captureToday } from '../../assets/capture-dates.mjs';
  import { parseCapture } from '../../assets/smart-capture-parser.mjs';
  import { priorityNames } from './task-actions.js';

  let {
    listId = '',
    sectionId = '',
    parentId = '',
    sections = [],
    onclose,
    onsaved,
    inline = false,
    formId,
    initialTitle = '',
    initialDescription = '',
    literalTitle = false,
  } = $props();

  const uid = $props.id();
  // Keep drafts scoped to this signed-in account and destination across history navigation.
  const draftKey = untrack(() =>
    JSON.stringify([
      'todoer-capture',
      appState.session.account_id,
      inline,
      listId,
      sectionId,
      parentId,
    ]),
  );
  const draft = untrack(() => {
    if (initialTitle || initialDescription)
      return { title: initialTitle, description: initialDescription };
    try {
      return JSON.parse(sessionStorage.getItem(draftKey));
    } catch {
      return null;
    }
  });
  let title = $state(draft?.title || '');
  let description = $state(draft?.description || '');
  let priority = $state(draft?.priority || '');
  let planned = $state(draft?.planned || '');
  let due = $state(draft?.due || '');
  let extra = $state('');
  $effect(() => {
    try {
      if (title || description || priority || planned || due)
        sessionStorage.setItem(
          draftKey,
          JSON.stringify({
            title,
            description,
            priority,
            planned,
            due,
            selected,
            literal,
          }),
        );
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* Private browsing may disable session storage. */
    }
  });
  let literal = $state(untrack(() => draft?.literal ?? literalTitle));
  let selected = $state(
    untrack(() => {
      const available = appState.session?.lists || [];
      const restore =
        !inline &&
        !parentId &&
        !sectionId &&
        draft?.selected != null &&
        (!draft.selected ||
          available.some((list) => list.writable && list.id === draft.selected));
      const id = restore
        ? draft.selected
        : available.find((list) => list.reference === listId)?.id || listId;
      // The empty option follows the account's current Inbox.
      return id === appState.session?.inbox_id ? '' : id;
    }),
  );
  let titleInput = $state();
  let descriptionInput = $state();
  let tools;
  let formatting = $state(false);
  let showOptions = $state(false);
  let caret = $state(0);
  let activeSuggestion = $state(0);
  let options = $state(null);
  let keepAdding = $state();
  let shift = $state(false);
  let busy = $state(false);
  let error = $state('');
  let saved = $state('');
  let account = $derived(appState.session?.account_id);
  let inbox = $derived(appState.session?.inbox_id);
  let lists = $derived(
    (appState.session?.lists || []).filter((list) => list.writable && list.id !== inbox),
  );
  let destination = $derived(selected || inbox || '');
  let destinationChoices = $derived(
    options?.destinations ||
      lists.map((list) => {
        const space = appState.session?.spaces?.find(
          ({ id }) => id === list.workspace_id,
        );
        return {
          list: list.title,
          list_id: list.id,
          space: space?.title || '',
          space_id: space?.id,
        };
      }),
  );
  let canChooseDestination = $derived(!inline && !parentId && !sectionId);
  let parsed = $derived(
    literal || options?.preferences?.smart_enabled === false
      ? { title: title.trim(), spans: [], warnings: [] }
      : parseCapture(title, {
          destinations: canChooseDestination ? destinationChoices : [],
          sections: sectionId || parentId ? [] : sections,
          dates: options?.preferences?.date_enabled !== false,
          now: captureToday(options?.timezone || appState.session?.prefs?.timezone),
          naturalDates: canChooseDestination,
        }),
  );
  let token = $derived(
    showOptions && /(?:^|\s)([@#+$])([^\s]*)$/.exec(title.slice(0, caret)),
  );
  let suggestions = $derived(
    token && !literal ? matchingSuggestions(token[1], token[2]) : [],
  );
  let repeat = $derived(
    (keepAdding ?? options?.preferences?.repeat_capture === true) !== shift,
  );

  $effect(() => {
    const scope = account;
    if (!scope) return;
    let active = true;
    api('/capture/options')
      .then((data) => {
        if (!active) return;
        options = data;
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  });

  $effect(() => {
    if (titleInput) titleInput.focus();
  });

  function matchingSuggestions(symbol, query) {
    let values;
    switch (symbol) {
      case '@':
        values = canChooseDestination ? destinationChoices.map(({ space }) => space) : [];
        break;
      case '#':
        values = canChooseDestination ? destinationChoices.map(({ list }) => list) : [];
        break;
      case '$':
        values = !sectionId && !parentId ? sections.map(({ title }) => title) : [];
        break;
      default:
        values = options?.tags || [];
    }
    return [...new Set(values)]
      .filter(
        (value) =>
          value && value.toLowerCase().startsWith(query.toLowerCase()) && value !== query,
      )
      .slice(0, 8);
  }

  async function selectSuggestion(value) {
    const formatted = /\s/.test(value) ? `"${value}"` : value;
    const start = caret - token[2].length;
    title = title.slice(0, start) + formatted + ' ' + title.slice(caret);
    caret = start + formatted.length + 1;
    showOptions = false;
    await tick();
    titleInput.focus();
    titleInput.setSelectionRange(caret, caret);
  }

  function keydown(event) {
    if (event.isComposing || event.ctrlKey || event.metaKey) return;
    if (suggestions.length) {
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        const offset = event.key === 'ArrowDown' ? 1 : -1;
        activeSuggestion =
          (activeSuggestion + suggestions.length + offset) % suggestions.length;
        return;
      }
      if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
        event.preventDefault();
        selectSuggestion(suggestions[activeSuggestion] || suggestions[0]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        showOptions = false;
        return;
      }
    }
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) event.currentTarget.form.requestSubmit();
    }
  }

  function atCursor(event) {
    caret = event.currentTarget.selectionStart;
    activeSuggestion = 0;
    showOptions = true;
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const scope = account;
    const target = parsed.destination?.list_id || destination;
    if (!scope || !target || !parsed.title) {
      error = !scope
        ? 'Sign in again to capture a task.'
        : !target
          ? 'Choose a list.'
          : 'Enter a task title.';
      return;
    }
    busy = true;
    error = '';
    saved = '';
    const retainForm = repeat || inline;
    const metadata = captureMetadata(parsed);
    if (priority) metadata.priority = Number(priority);
    if (planned) metadata.planned_date = planned;
    if (due) metadata.due_date = due;
    let record;
    try {
      record = await queueCapture(
        scope,
        target,
        parsed.title,
        description,
        parsed.section_id || sectionId || null,
        parsed.spans.length || priority || planned || due ? metadata : null,
        parentId || null,
      );
    } catch (queueError) {
      error = `Could not save this capture on this device. ${queueError.message}`;
      busy = false;
      return;
    }
    title = '';
    description = '';
    formatting = false;
    priority = '';
    planned = '';
    due = '';
    extra = '';
    literal = false;
    showOptions = false;
    if (retainForm) titleInput?.focus();
    try {
      const pending = navigator.onLine ? await syncCapture(scope, record.key) : record;
      if (pending) {
        saved =
          pending.status === 'needs_attention'
            ? `Capture needs attention. ${pending.error}`
            : 'Task saved on this device. It will sync when connected.';
        toast(saved);
      } else {
        onsaved?.({ listId: target, pending: false });
      }
    } catch {
      saved = 'Task saved on this device. It will sync when connected.';
      toast(saved);
    } finally {
      busy = false;
      if (!retainForm) onclose?.();
    }
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Shift') shift = true;
  }}
  onkeyup={(event) => {
    if (event.key === 'Shift') shift = false;
  }}
  onblur={() => {
    shift = false;
  }}
/>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Form-level keyboard shortcuts for the editor) -->
<form
  use:revealComposer
  id={formId}
  class="composer capture-composer"
  aria-label={parentId ? 'Add sub-task' : 'Add task'}
  class:inline-capture={inline}
  class:section-capture={sectionId}
  onsubmit={submit}
  onkeydown={(event) => formKeys(event, onclose)}
  data-child-form={parentId || undefined}
>
  <div class="composer-body capture-fields">
    <div class="smart-capture-input">
      <label class="sr-only" for={`${uid}-title`}>
        {parentId ? 'Sub-task title' : inline ? 'Task name' : 'Task'}
      </label>
      <textarea
        id={`${uid}-title`}
        name="title"
        class="composer-title"
        use:autosize={title}
        placeholder={parentId ? 'Sub-task name' : 'Task name'}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-activedescendant={suggestions.length
          ? `${uid}-suggestion-${activeSuggestion}`
          : undefined}
        aria-controls={`${uid}-suggestions`}
        aria-describedby={`${uid}-interpretation`}
        bind:this={titleInput}
        bind:value={title}
        oninput={atCursor}
        onclick={atCursor}
        onkeydown={keydown}
        required
        maxlength="500"
        autocomplete="off"
        rows="1"></textarea>
      <ul
        id={`${uid}-suggestions`}
        role="listbox"
        aria-label="Capture suggestions"
        class="capture-suggestions"
        hidden={!suggestions.length}
      >
        {#each suggestions as suggestion, index (suggestion)}
          <li role="presentation">
            <button
              id={`${uid}-suggestion-${index}`}
              type="button"
              role="option"
              aria-selected={index === activeSuggestion}
              class:active={index === activeSuggestion}
              onclick={() => selectSuggestion(suggestion)}
            >
              {token[1]}{suggestion}
            </button>
          </li>
        {/each}
      </ul>
    </div>
    <label class="sr-only" for={`${uid}-desc`}>
      {parentId ? 'Sub-task description' : 'Task description'}
    </label>
    <textarea
      id={`${uid}-desc`}
      bind:this={descriptionInput}
      onfocus={() => (formatting = true)}
      onkeydown={(event) => tools?.shortcut(event)}
      name="description"
      class="composer-description"
      use:autosize={description}
      placeholder="Description (optional)"
      bind:value={description}
      rows="1"
      maxlength="100000"></textarea>
    {#if formatting || description}<div class="capture-formatting">
        <MarkdownTools
          bind:this={tools}
          input={descriptionInput}
          bind:value={description}
          {busy}
        />
      </div>{/if}
    <div id={`${uid}-interpretation`} class="smart-capture" aria-live="polite">
      {#if title.trim() && (parsed.spans.length || parsed.warnings.length || literal)}
        <div class="capture-result">
          {#if parsed.spans.length}<strong>{parsed.title}</strong>{/if}
          <div class="capture-tags">
            {#each parsed.spans as span (span.start)}
              {#if !(span.kind === 'priority' && priority) && !(span.kind === 'planned' && planned) && !(span.kind === 'due' && due)}
                <span
                  class="inbox-tag"
                  class:tag-pill={span.kind === 'tag'}
                  class:capture-date={span.kind === 'due' || span.kind === 'planned'}
                  data-date-kind={span.kind}
                >
                  {spanLabel(span)}
                </span>
              {/if}
            {/each}
          </div>
          {#each parsed.warnings as warning}
            <p>{warning}</p>
          {/each}
          <button
            type="button"
            class="quiet"
            onclick={() => {
              literal = !literal;
            }}
          >
            {literal ? 'Interpret notation' : 'Use literal text'}
          </button>
        </div>
      {/if}
    </div>

    <div class="capture-tools">
      {#if canChooseDestination}
        <label class="capture-select">
          <Icon name="inbox" size={16} />
          <select aria-label="Destination" name="list_id" bind:value={selected}>
            {#if inbox}<option value="">Inbox</option>{:else}<option value="" disabled>
                Choose a list
              </option>{/if}
            {#each lists as list (list.id)}
              {@const space = appState.session?.spaces?.find(
                ({ id }) => id === list.workspace_id,
              )}
              <option value={list.id}>
                {space ? '@' + (space.slug || space.title) + ' / ' : ''}{list.title}
              </option>
            {/each}
          </select>
        </label>
      {/if}

      <button
        type="button"
        class="secondary"
        aria-expanded={extra === 'dates'}
        aria-controls={`${uid}-dates`}
        onclick={() => (extra = extra === 'dates' ? '' : 'dates')}
      >
        <Icon name="calendar" size={16} />
        {planned || due ? 'Dates set' : 'Dates'}
      </button>
      <label class="capture-select">
        <Icon name="flag" size={16} />
        <select aria-label="Priority" name="priority" bind:value={priority}>
          <option value="">Priority</option>
          {#each priorityNames as name, value}
            <option value={String(value)}>P{value} · {name}</option>
          {/each}
        </select>
      </label>
      <button
        type="button"
        class="quiet capture-shortcuts"
        aria-label="Shortcuts"
        title="Shortcuts"
        aria-expanded={extra === 'shortcuts'}
        aria-controls={`${uid}-shortcuts`}
        onclick={() => (extra = extra === 'shortcuts' ? '' : 'shortcuts')}
      >
        <Icon name="info" size={17} /> <span>Shortcuts</span>
      </button>
    </div>
    <div
      class="capture-extra capture-dates"
      id={`${uid}-dates`}
      hidden={extra !== 'dates'}
    >
      <label class="field">
        Planned date <input type="date" name="planned_date" bind:value={planned} />
      </label>
      <label class="field">
        Due date <input type="date" name="due_date" bind:value={due} />
      </label>
    </div>
    <div
      class="capture-extra capture-shortcut-help"
      id={`${uid}-shortcuts`}
      hidden={extra !== 'shortcuts'}
    >
      <span><code>+tag</code> Tag</span>
      <span><code>!!</code> Priority</span>
      <span><code>:30m</code> Duration</span>
      <span><code>.tomorrow</code> Planned</span>
      <span><code>-friday</code> Due</span>
      {#if canChooseDestination}<span><code>@space#list</code> Destination</span>{/if}
      {#if sections.length && !sectionId}<span><code>$section</code> Section</span>{/if}
    </div>
    {#if error}<p class="field-help" role="alert">{error}</p>{/if}
    {#if saved}<p class="field-help" role="status">{saved}</p>{/if}
  </div>
  <div class="composer-footer capture-footer">
    {#if !inline}
      <label class="capture-repeat">
        <input
          class="toggle"
          type="checkbox"
          checked={repeat}
          onchange={(event) => {
            keepAdding = event.currentTarget.checked !== shift;
          }}
        /> Keep adding
      </label>
    {/if}
    <FormActions
      submitLabel={parentId ? 'Add sub-task' : 'Add task'}
      {busy}
      busyLabel="Adding…"
      disabled={!parsed.title}
      oncancel={onclose}
      childCancel={parentId}
    />
  </div>
</form>
