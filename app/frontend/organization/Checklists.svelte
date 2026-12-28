<script>
  import { onMount, tick } from 'svelte';
  import { api } from '../api.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import Dialog from '../Dialog.svelte';
  import FormActions from '../FormActions.svelte';
  import { formKeys } from '../forms.js';
  import Loading from '../Loading.svelte';
  import { refresh, toast } from '../state.svelte.js';

  let { listId, listSlug, onclose } = $props();
  const collection = '/organization/checklists';
  const read = new AbortController();
  const retryKeys = new Map();
  const id = $props.id();
  let checklists = $state(null);
  let editing = $state(false);
  let original = $state(null);
  let name = $state('');
  let lines = $state('');
  let busy = $state(false);
  let loading = $state(true);
  let adding = $state('');
  let error = $state('');
  let nameField;
  let newButton;
  const path = (checklist) => collection + '/' + encodeURIComponent(checklist.id);

  onMount(() => {
    void load();
    return () => read.abort();
  });

  async function load() {
    loading = true;
    error = '';
    try {
      checklists = await api(collection, 'GET', undefined, {}, read.signal);
    } catch (problem) {
      if (!read.signal.aborted) error = problem.message;
    } finally {
      loading = false;
    }
  }

  async function edit(checklist = null) {
    original = checklist;
    name = checklist?.name ?? '';
    lines = checklist?.items.join('\n') ?? '';
    error = '';
    editing = true;
    await tick();
    nameField?.focus();
  }

  async function showChecklists() {
    editing = false;
    error = '';
    await tick();
    newButton?.focus({ preventScroll: true });
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const items = lines
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!name.trim() || !items.length) {
      error = 'Enter a checklist name and at least one task.';
      return;
    }
    busy = true;
    error = '';
    try {
      const checklist = { name: name.trim(), items };
      const saved = original
        ? await api(path(original), 'PUT', { revision: original.revision, checklist })
        : await api(collection, 'POST', checklist);
      checklists = [...checklists.filter((item) => item.id !== saved.id), saved].sort(
        (a, b) => a.name.localeCompare(b.name),
      );
    } catch (problem) {
      error = problem.message;
      return;
    } finally {
      busy = false;
    }
    await showChecklists();
  }

  async function remove() {
    const checklist = original;
    if (!checklist || busy) return;
    if (
      !(await confirmAction(`Delete “${checklist.name}”?`, {
        title: 'Delete checklist?',
        acceptLabel: 'Delete',
      }))
    )
      return;
    busy = true;
    error = '';
    try {
      await api(path(checklist), 'DELETE', { revision: checklist.revision });
      checklists = checklists.filter((item) => item.id !== checklist.id);
    } catch (problem) {
      error = problem.message;
      return;
    } finally {
      busy = false;
    }
    await showChecklists();
  }

  async function add(checklist) {
    if (busy) return;
    const attempt = `${checklist.id}:${checklist.revision}`;
    const key = retryKeys.get(attempt) || crypto.randomUUID();
    retryKeys.set(attempt, key);
    busy = true;
    adding = checklist.id;
    error = '';
    try {
      const tasks = await api(
        path(checklist) + '/apply',
        'POST',
        {
          list_id: listId,
          revision: checklist.revision,
        },
        { 'Idempotency-Key': key },
      );
      retryKeys.delete(attempt);
      onclose();
      refresh();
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
  onclose={() => {
    if (!busy) onclose();
  }}
>
  {#if editing}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the form handles its submit shortcut) -->
    <form class="entry-form" onsubmit={save} onkeydown={formKeys}>
      <label class="field" for={id + '-name'}>
        Checklist name
        <input
          id={id + '-name'}
          bind:this={nameField}
          bind:value={name}
          disabled={busy}
          required
        />
      </label>
      <div class="field">
        <label for={id + '-items'}>Tasks</label>
        <textarea
          id={id + '-items'}
          aria-describedby={id + '-hint'}
          rows="6"
          bind:value={lines}
          disabled={busy}
          required></textarea>
        <span class="field-help" id={id + '-hint'}>
          Enter one task per line, in the order you want them added.
        </span>
      </div>
      {#if error}<p role="alert">{error}</p>{/if}
      <FormActions submitLabel="Save checklist" {busy} oncancel={showChecklists}>
        {#if original}<button
            type="button"
            class="quiet mr-auto"
            disabled={busy}
            onclick={remove}
          >
            Delete checklist…
          </button>{/if}
      </FormActions>
    </form>
  {:else}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if loading}
      <Loading label="Loading checklists" compact />
    {:else if checklists}
      {#if checklists.length}
        <p class="muted">Add tasks from a checklist to #{listSlug}.</p>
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
                disabled={busy}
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
        onclick={() => edit()}
      >
        New checklist
      </button>
    {:else}
      <button type="button" class="secondary" onclick={load}>Retry</button>
    {/if}
  {/if}
</Dialog>
