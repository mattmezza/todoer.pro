<script>
  import Dialog from '../Dialog.svelte';
  import FormActions from '../FormActions.svelte';
  import { formKeys } from '../forms.js';
  import { appState, refresh } from '../state.svelte.js';
  import { applyChecklist } from './checklist-templates.js';

  let { checklist, onclose, onapplied, onconflict } = $props();
  let listId = $state('');
  let busy = $state(false);
  let error = $state('');
  let lists = $derived(appState.session.lists.filter((list) => list.writable));
  let destination = $derived(lists.find((list) => list.id === listId));
  let personal = $derived(lists.filter((list) => !list.workspace_id));
  let groups = $derived(
    appState.session.spaces
      .map((space) => ({
        ...space,
        lists: lists.filter((list) => list.workspace_id === space.id),
      }))
      .filter((space) => space.lists.length),
  );

  async function apply(event) {
    event.preventDefault();
    if (busy || !destination) return;
    const list = destination;
    let tasks;
    busy = true;
    error = '';
    try {
      tasks = await applyChecklist(checklist, list.id);
    } catch (problem) {
      error = problem.message;
      if (problem.status === 409 || problem.status === 404) onconflict();
      return;
    } finally {
      busy = false;
    }
    refresh();
    onapplied(list, tasks.length);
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
      <label class="field">
        Destination list
        <select bind:value={listId} disabled={busy} required>
          <option value="" disabled>Choose a list</option>
          {#if personal.length}
            <optgroup label="Personal lists">
              {#each personal as list (list.id)}<option value={list.id}>
                  {list.title}
                </option>{/each}
            </optgroup>
          {/if}
          {#each groups as space (space.id)}
            <optgroup label={space.title}>
              {#each space.lists as list (list.id)}<option value={list.id}>
                  {list.title}
                </option>{/each}
            </optgroup>
          {/each}
        </select>
      </label>
    {:else}
      <p>There are no lists you can add tasks to.</p>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <FormActions
      submitLabel="Add tasks"
      busyLabel="Adding…"
      {busy}
      disabled={!destination}
      oncancel={onclose}
    />
  </form>
</Dialog>
