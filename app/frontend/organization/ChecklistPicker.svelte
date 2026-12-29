<script>
  import { onMount, tick, untrack } from 'svelte';
  import Dialog from '../Dialog.svelte';
  import Loading from '../Loading.svelte';
  import { refresh, toast } from '../state.svelte.js';
  import ChecklistSection from './ChecklistSection.svelte';
  import ChecklistEditor from './ChecklistEditor.svelte';
  import {
    applyChecklist,
    fetchChecklists,
    withSavedChecklist,
  } from './checklist-templates.js';

  let { listId, listSlug, sections, initialSection, onclose, onapplied } = $props();
  let section = $state(untrack(() => initialSection));
  const read = new AbortController();
  let checklists = $state(null);
  let editing = $state(false);
  let original = $state(null);
  let busy = $state(false);
  let loading = $state(true);
  let adding = $state('');
  let error = $state('');
  let newButton;

  onMount(() => {
    void load();
    return () => read.abort();
  });

  async function load() {
    loading = true;
    error = '';
    try {
      checklists = await fetchChecklists(read.signal);
    } catch (problem) {
      if (!read.signal.aborted) error = problem.message;
    } finally {
      loading = false;
    }
  }

  function edit(checklist) {
    original = checklist;
    error = '';
    editing = true;
  }

  async function showChecklists() {
    editing = false;
    error = '';
    await tick();
    newButton?.focus({ preventScroll: true });
  }

  function saved(checklist) {
    checklists = withSavedChecklist(checklists, checklist);
    void showChecklists();
  }

  function removed(checklist) {
    checklists = checklists.filter((item) => item.id !== checklist.id);
    void showChecklists();
  }

  async function add(checklist) {
    if (busy || section?.title.trim() === '') return;
    busy = true;
    adding = checklist.id;
    error = '';
    try {
      const tasks = await applyChecklist(checklist, listId, section);
      onclose();
      refresh();
      onapplied(tasks[0]?.section_id);
      toast(`Added ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}.`);
    } catch (problem) {
      error = problem.message;
    } finally {
      adding = '';
      busy = false;
    }
  }
</script>

<Dialog
  title={editing ? (original ? 'Edit checklist' : 'New checklist') : 'Checklists'}
  data-checklist-editor={editing || undefined}
  onclose={() => {
    if (!busy) onclose();
  }}
>
  {#if editing}
    <ChecklistEditor
      {original}
      bind:busy
      onsaved={saved}
      onremoved={removed}
      oncancel={showChecklists}
    />
  {:else}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if loading}
      <Loading label="Loading checklists" compact />
    {:else if checklists}
      {#if checklists.length}
        <div class="grid gap-3">
          <p class="field-help wrap-anywhere">
            Add tasks to <strong>#{listSlug}</strong>.
          </p>
          <ChecklistSection {sections} bind:section {busy} />
        </div>
        <ul class="my-2">
          {#each checklists as checklist (checklist.id)}
            <li
              class="flex flex-wrap items-center gap-2 border-b border-[var(--line)] py-2"
            >
              <div class="min-w-0 flex-1 wrap-anywhere">
                <p>{checklist.name}</p>
                <p class="field-help">
                  {checklist.items.length}
                  {checklist.items.length === 1 ? 'task' : 'tasks'}
                </p>
              </div>
              <button
                type="button"
                class="quiet"
                disabled={busy}
                aria-label={'Edit ' + checklist.name}
                onclick={() => edit(checklist)}
              >
                Edit
              </button>
              <button
                type="button"
                class="secondary"
                disabled={busy || section?.title.trim() === ''}
                aria-busy={adding === checklist.id}
                aria-label={'Add ' + checklist.name + ' to this list'}
                onclick={() => add(checklist)}
              >
                {adding === checklist.id ? 'Adding…' : 'Add'}
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">
          Save tasks you do together so you can add them to any list when you need them.
        </p>
      {/if}
      <button
        type="button"
        class="primary mt-3"
        bind:this={newButton}
        disabled={busy}
        onclick={() => edit(null)}
      >
        New checklist
      </button>
    {:else}
      <button type="button" class="secondary" onclick={load}>Retry</button>
    {/if}
  {/if}
</Dialog>
