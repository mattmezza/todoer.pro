<script>
  import { captureMetadata } from './structured-edit.js';
  import { tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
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
  $effect(() => {
    try {
      if (title || description)
        sessionStorage.setItem(draftKey, JSON.stringify({ title, description }));
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* Private browsing may disable session storage. */
    }
  });
  let literal = $state(untrack(() => literalTitle));
  let selected = $state(
    untrack(
      () =>
        appState.session?.lists?.find((list) => list.reference === listId)?.id || listId,
    ),
  );
  let titleInput = $state();
  let showOptions = $state(false);
  let caret = $state(0);
  let activeSuggestion = $state(0);
  let options = $state(null);
  let keepAdding = $state(false);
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
  let repeat = $derived(keepAdding !== shift);

  $effect(() => {
    const scope = account;
    if (!scope) return;
    let active = true;
    api('/capture/options')
      .then((data) => {
        if (!active) return;
        options = data;
        keepAdding = data.preferences?.repeat_capture === true;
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
    if (event.key === 'Escape' && inline && onclose) {
      event.stopPropagation();
      onclose();
    }
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      event.currentTarget.form.requestSubmit();
    }
  }

  function atCursor(event) {
    caret = event.currentTarget.selectionStart;
    activeSuggestion = 0;
    showOptions = true;
  }

  function spanLabel(span) {
    switch (span.kind) {
      case 'tag':
        return `+${span.value}`;
      case 'priority':
        return `P${span.value} · ${priorityNames[span.value]}`;
      case 'planned':
        return `Planned ${span.value}`;
      case 'due':
        return `Due ${span.value}`;
      case 'duration':
        return `${span.value} min`;
      case 'space':
        return `@${span.value}`;
      case 'section':
        return `$${span.value}`;
      default:
        return `#${span.value}`;
    }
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
    let record;
    try {
      record = await queueCapture(
        scope,
        target,
        parsed.title,
        description,
        parsed.section_id || sectionId || null,
        parsed.spans.length ? captureMetadata(parsed) : null,
        parentId || null,
      );
    } catch (queueError) {
      error = `Could not save this capture on this device. ${queueError.message}`;
      busy = false;
      return;
    }
    title = '';
    description = '';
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
        saved = 'Task added.';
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

<form
  id={formId}
  class="entry-form"
  class:inline-capture={inline}
  class:section-capture={sectionId}
  class:quick-capture-form={!inline}
  onsubmit={submit}
  data-child-form={parentId || undefined}
>
  <div class="capture-entry" class:quick-capture-fields={!inline}>
    <div class="smart-capture-input">
      <label class="sr-only" for={`${uid}-title`}>
        {parentId ? 'Sub-task title' : inline ? 'Task name' : 'Task'}
      </label>
      <textarea
        id={`${uid}-title`}
        name="title"
        class="capture-title min-h-11"
        placeholder={inline
          ? parentId
            ? 'Sub-task name'
            : 'Task name'
          : 'What’s on your mind?'}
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
    <label class="sr-only" for={`${uid}-desc`}>Task description</label>
    <textarea
      id={`${uid}-desc`}
      name="description"
      class="capture-entry-description"
      class:quick-capture-description={!inline}
      placeholder="Description"
      bind:value={description}
      rows={inline ? 2 : 1}
      maxlength="100000"></textarea>
  </div>
  {#if canChooseDestination}
    <label class="capture-destination-field">
      Destination
      <select name="list_id" bind:value={selected}>
        {#if inbox}<option value="">Inbox</option>{:else}<option value="" disabled>
            Choose a list
          </option>{/if}
        {#each lists as list (list.id)}
          <option value={list.id}>{list.title}</option>
        {/each}
      </select>
    </label>
  {/if}
  <div id={`${uid}-interpretation`} class="smart-capture" aria-live="polite">
    {#if title.trim() && (parsed.spans.length || parsed.warnings.length || literal)}
      <div class="capture-result">
        {#if parsed.spans.length}<strong>{parsed.title}</strong>{/if}
        <div class="capture-tags">
          {#each parsed.spans as span (span.start)}
            <span
              class="inbox-tag"
              class:tag-pill={span.kind === 'tag'}
              class:capture-date={span.kind === 'due' || span.kind === 'planned'}
              data-date-kind={span.kind}
            >
              {spanLabel(span)}
            </span>
          {/each}
        </div>
        {#each parsed.warnings as warning}
          <p>{warning}</p>
        {/each}
        <button
          type="button"
          class="min-h-11"
          onclick={() => {
            literal = !literal;
          }}
        >
          {literal ? 'Interpret notation' : 'Use literal text'}
        </button>
      </div>
    {/if}
  </div>
  <div
    class="inline-actions"
    class:composer-actions={parentId}
    class:quick-capture-actions={!inline}
  >
    <details class="capture-help">
      <summary class="min-h-11">Shortcuts</summary>
      <p><code>+tag</code> · <code>!!</code> priority · <code>:30m</code> duration</p>
      <p><code>.tomorrow</code> planned · <code>-friday</code> due</p>
      {#if canChooseDestination}<p><code>@space#list</code> destination</p>{/if}
      {#if sections.length && !sectionId}<p><code>$section</code> destination</p>{/if}
    </details>
    {#if !inline}
      <label class="quick-capture-repeat">
        <input
          type="checkbox"
          checked={repeat}
          onchange={(event) => {
            keepAdding = event.currentTarget.checked !== shift;
          }}
        /> Keep adding
      </label>
    {/if}
    {#if onclose}<button
        type="button"
        data-child-cancel={parentId || undefined}
        onclick={onclose}
      >
        Cancel
      </button>{/if}
    <button type="submit" class="primary" disabled={busy}>
      {busy ? 'Adding…' : parentId ? 'Add sub-task' : 'Add task'}
    </button>
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if saved}<p role="status">{saved}</p>{/if}
</form>
