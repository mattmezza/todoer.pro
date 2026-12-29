<script>
  import { onMount, tick } from 'svelte';
  import { confirmAction } from '../confirmation.svelte.js';
  import FormActions from '../FormActions.svelte';
  import { formKeys } from '../forms.js';
  import ChecklistTasks, {
    draftTask,
    revealUntitled,
    serializeTask,
  } from './ChecklistTasks.svelte';
  import {
    deleteChecklist,
    pendingChecklist,
    saveChecklist,
    taskCount,
  } from './checklist-templates.js';

  let {
    original,
    onsaved,
    onremoved,
    oncancel,
    onconflict,
    busy = $bindable(false),
  } = $props();
  const id = $props.id();
  let name = $state('');
  let lines = $state('');
  let tasks = $state([]);
  let error = $state('');
  let announcement = $state('');
  let structured = $state(false);
  let count = $derived(taskCount(tasks));
  let nameField;

  onMount(() => {
    const fields = original ?? pendingChecklist();
    name = fields?.name ?? '';
    structured = !!original || !!fields?.items.some((item) => typeof item !== 'string');
    if (structured) tasks = fields.items.map(draftTask);
    else lines = fields?.items.join('\n') ?? '';
    void tick().then(() => nameField?.focus());
  });

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const items = structured
      ? tasks.map(serializeTask)
      : lines
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
    if (!name.trim() || !items.length) {
      error = 'Enter a checklist name and at least one task.';
      return;
    }
    if (structured) {
      const missing = revealUntitled(tasks);
      if (missing) {
        error = 'Enter a title for each task.';
        await tick();
        document.getElementById(missing)?.focus();
        return;
      }
    }
    busy = true;
    error = '';
    let saved;
    try {
      saved = await saveChecklist(original, { name: name.trim(), items });
    } catch (problem) {
      error = problem.message;
      if (problem.status === 409 || problem.status === 404) onconflict?.();
      return;
    } finally {
      busy = false;
    }
    onsaved(saved);
  }

  async function remove() {
    if (!original || busy) return;
    if (
      !(await confirmAction(`Delete “${original.name}”?`, {
        title: 'Delete checklist?',
        acceptLabel: 'Delete',
      }))
    )
      return;
    busy = true;
    error = '';
    try {
      await deleteChecklist(original);
    } catch (problem) {
      error = problem.message;
      if (problem.status === 409 || problem.status === 404) onconflict?.();
      return;
    } finally {
      busy = false;
    }
    onremoved(original);
  }
</script>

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
    {#if structured}
      <section class="grid min-w-0 gap-2" aria-labelledby={id + '-tasks'}>
        <h3
          class="flex items-baseline justify-between gap-2 text-sm font-semibold"
          id={id + '-tasks'}
        >
          Tasks
          <span class="field-help">{count} of 100</span>
        </h3>
        <ChecklistTasks
          bind:items={tasks}
          {busy}
          canAdd={count < 100}
          announce={(message) => (announcement = message)}
        />
        <p class="sr-only" role="status">{announcement}</p>
      </section>
    {:else}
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
    {/if}
  </div>
  {#if error}<p class="checklist-error" role="alert">{error}</p>{/if}
  <FormActions submitLabel="Save checklist" {busy} {oncancel}>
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
