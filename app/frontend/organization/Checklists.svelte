<script module>
  const attempts = new Map();

  function readAttempt(scope) {
    if (attempts.has(scope)) return attempts.get(scope);
    try {
      return JSON.parse(sessionStorage.getItem(scope));
    } catch {
      return null;
    }
  }

  function writeAttempt(scope, attempt) {
    try {
      if (attempt) sessionStorage.setItem(scope, JSON.stringify(attempt));
      else sessionStorage.removeItem(scope);
      attempts.delete(scope);
    } catch {
      if (attempt) attempts.set(scope, attempt);
      else attempts.delete(scope);
    }
  }
</script>

<script>
  import { onMount, tick } from 'svelte';
  import { api } from '../api.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import Dialog from '../Dialog.svelte';
  import FormActions from '../FormActions.svelte';
  import { formKeys } from '../forms.js';
  import Loading from '../Loading.svelte';
  import { appState, refresh, toast } from '../state.svelte.js';

  let { listId, listSlug, onclose, onapplied } = $props();
  const collection = '/organization/checklists';
  const read = new AbortController();
  const id = $props.id();
  let accountScope = $derived(`todoer:${appState.session?.account_id}:checklists`);
  let createScope = $derived(`${accountScope}:create`);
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
    const fields = checklist ?? readAttempt(createScope)?.fields;
    name = fields?.name ?? '';
    lines = fields?.items.join('\n') ?? '';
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

  async function create(fields) {
    const scope = createScope;
    const previous = readAttempt(scope);
    const key =
      JSON.stringify(previous?.fields) === JSON.stringify(fields)
        ? previous.key
        : crypto.randomUUID();
    writeAttempt(scope, { key, fields });
    const saved = await api(collection, 'POST', fields, { 'Idempotency-Key': key });
    writeAttempt(scope, null);
    return saved;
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
        : await create(checklist);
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
    const scope = `${accountScope}:${listId}:${checklist.id}`;
    const { key, revision } = readAttempt(scope) ?? {
      key: crypto.randomUUID(),
      revision: checklist.revision,
    };
    writeAttempt(scope, { key, revision });
    busy = true;
    adding = checklist.id;
    error = '';
    try {
      const tasks = await api(
        path(checklist) + '/apply',
        'POST',
        {
          list_id: listId,
          revision,
        },
        { 'Idempotency-Key': key },
      );
      writeAttempt(scope, null);
      onclose();
      refresh();
      onapplied();
      toast(`Added ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}.`);
    } catch (problem) {
      error = problem.message;
      if (problem.status === 409 && revision !== checklist.revision)
        writeAttempt(scope, null);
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
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the form handles its submit shortcut) -->
    <form class="entry-form checklist-form" onsubmit={save} onkeydown={formKeys}>
      <div class="checklist-fields">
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
      </div>
      <FormActions submitLabel="Save checklist" {busy} oncancel={showChecklists}>
        {#if original}<button
            type="button"
            class="quiet mr-auto"
            aria-label="Delete checklist…"
            disabled={busy}
            onclick={remove}
          >
            Delete
          </button>{/if}
      </FormActions>
    </form>
  {:else}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if loading}
      <Loading label="Loading checklists" compact />
    {:else if checklists}
      {#if checklists.length}
        <p class="field-help">Add tasks to <strong>#{listSlug}</strong>.</p>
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

<style>
  .checklist-fields {
    display: grid;
    gap: 16px;
  }

  @media (max-width: 640px) {
    :global(dialog.app-dialog[data-checklist-editor][open]) {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .checklist-form {
      grid-template-rows: minmax(0, 1fr) auto;
      min-height: 0;
    }

    .checklist-fields {
      align-content: start;
      overflow-y: auto;
      margin: -4px;
      padding: 4px;
    }

    :global(.app-dialog) .checklist-form > :global(.form-actions) {
      position: static;
      margin-bottom: 0;
      padding-block-end: 0;
    }
  }
</style>
