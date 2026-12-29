<script>
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
  import ChecklistChoice from './ChecklistChoice.svelte';
  import ChecklistSection from './ChecklistSection.svelte';
  import Dialog from '../Dialog.svelte';
  import FormActions from '../FormActions.svelte';
  import { formKeys } from '../forms.js';
  import { appState, refresh } from '../state.svelte.js';
  import { applyChecklist } from './checklist-templates.js';

  let { checklist, onclose, onapplied, onconflict } = $props();
  let listId = $state('');
  let section = $state(null);
  let sections = $state(null);
  let loadError = $state('');
  let reload = $state(0);
  let busy = $state(false);
  let error = $state('');
  let lists = $derived(appState.session.lists.filter((list) => list.writable));
  let destination = $derived(lists.find((list) => list.id === listId));
  let groups = $derived(
    [{ id: null, title: 'Personal lists' }, ...appState.session.spaces]
      .map((space) => ({
        ...space,
        lists: lists.filter((list) => (list.workspace_id ?? null) === space.id),
      }))
      .filter((space) => space.lists.length),
  );

  $effect(() => {
    reload;
    const id = listId;
    section = null;
    sections = null;
    loadError = '';
    error = '';
    if (!id) return;
    const controller = new AbortController();
    api(
      `/lists/${encodeURIComponent(id)}/sections`,
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) sections = result;
      })
      .catch((failure) => {
        if (!controller.signal.aborted) loadError = failure.message;
      });
    return () => controller.abort();
  });

  async function apply(event) {
    event.preventDefault();
    if (busy || !destination || !sections || section?.title.trim() === '') return;
    const list = destination;
    let tasks;
    busy = true;
    error = '';
    try {
      tasks = await applyChecklist(checklist, list.id, section);
    } catch (problem) {
      error = problem.message;
      if (problem.status === 409 || problem.status === 404) onconflict();
      return;
    } finally {
      busy = false;
    }
    refresh();
    onapplied(list, tasks.length, tasks[0]?.section_id);
  }
</script>

<Dialog
  title="Add checklist to list"
  onclose={() => {
    if (!busy) void onclose();
  }}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the form handles its submit shortcut) -->
  <form class="entry-form checklist-application" onsubmit={apply} onkeydown={formKeys}>
    <p class="muted">
      <strong>{checklist.name}</strong> · {checklist.items.length}
      {checklist.items.length === 1 ? 'task' : 'tasks'}
    </p>
    {#if lists.length}
      <ChecklistChoice
        label="Destination list"
        value={destination?.title ?? 'Choose a list'}
        disabled={busy}
      >
        {#each groups as group (group.id)}
          <p class="field-help px-3 py-2">{group.title}</p>
          {#each group.lists as list (list.id)}
            <button
              type="button"
              aria-pressed={list.id === listId}
              onclick={() => (listId = list.id)}
            >
              {list.title}
              {#if list.id === listId}<Icon name="check" size={16} class="ml-auto" />{/if}
            </button>
          {/each}
        {/each}
      </ChecklistChoice>
      {#if destination}
        {#if sections}
          <ChecklistSection {sections} bind:section {busy} />
        {:else if loadError}
          <p role="alert">{loadError}</p>
          <button type="button" class="secondary" onclick={() => reload++}>
            Retry loading sections
          </button>
        {:else}
          <p class="muted" role="status">Loading sections…</p>
        {/if}
      {/if}
    {:else}
      <p>There are no lists you can add tasks to.</p>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <FormActions
      submitLabel="Add tasks"
      busyLabel="Adding…"
      {busy}
      disabled={!destination || !sections || section?.title.trim() === ''}
      oncancel={onclose}
    />
  </form>
</Dialog>
