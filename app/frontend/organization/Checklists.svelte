<script>
  import { onMount, tick } from 'svelte';
  import DeferredForm from '../DeferredForm.svelte';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import PageHeader from '../PageHeader.svelte';
  import {
    checklistSummary,
    fetchChecklists,
    withSavedChecklist,
  } from './checklist-templates.js';

  const read = new AbortController();
  const previewSize = 3;
  let checklists = $state(null);
  let error = $state('');
  let receipt = $state(null);
  let editor = $state(null);
  let applying = $state(null);
  let outdated = false;
  let templatesRevision = 0;
  let newButton;
  let trigger;

  onMount(() => {
    void load();
    return () => read.abort();
  });

  async function load() {
    const revision = ++templatesRevision;
    error = '';
    try {
      const templates = await fetchChecklists(read.signal);
      if (revision === templatesRevision && !read.signal.aborted) checklists = templates;
    } catch (problem) {
      if (revision === templatesRevision && !read.signal.aborted) error = problem.message;
    }
  }

  function edit(event, original = null) {
    trigger = event.currentTarget;
    editor = { original };
  }

  function apply(event, checklist) {
    trigger = event.currentTarget;
    applying = checklist;
    receipt = null;
  }

  async function closeDialog() {
    editor = null;
    applying = null;
    if (outdated) {
      outdated = false;
      void load();
    }
    await tick();
    (trigger?.isConnected ? trigger : newButton)?.focus({ preventScroll: true });
  }

  function markOutdated() {
    outdated = true;
  }

  function saved(checklist) {
    templatesRevision++;
    checklists = withSavedChecklist(checklists, checklist);
    void closeDialog();
  }

  function removed(checklist) {
    templatesRevision++;
    checklists = checklists.filter((item) => item.id !== checklist.id);
    void closeDialog();
  }

  function applied(list, count, sectionId) {
    receipt = { list, count, sectionId };
    void closeDialog();
  }
</script>

<svelte:head><title>Checklists · Todoer</title></svelte:head>

{#snippet newChecklist()}
  <button
    type="button"
    class="primary checklist-new min-h-11 min-w-11 justify-center"
    bind:this={newButton}
    aria-label="New checklist"
    title="New checklist"
    onclick={(event) => edit(event)}
  >
    <Icon name="plus" size={18} /><span>New checklist</span>
  </button>
{/snippet}

{#snippet preview(items, start = 1, depth = 1)}
  <ol
    class="checklist-preview"
    class:checklist-preview-compact={depth > 3}
    role="list"
    {start}
  >
    {#each items as item}
      <li>
        <span class="checklist-item-mark" aria-hidden="true"></span>
        <div class="min-w-0">
          <div class="checklist-preview-title">
            {typeof item === 'string' ? item : item.title}
          </div>
          {#if item.description}
            <p class="checklist-preview-description">{item.description}</p>
          {/if}
          {#if item.tags?.length}
            <ul class="checklist-tags" role="list" aria-label="Tags">
              {#each item.tags as tag}<li class="checklist-tag">{tag}</li>{/each}
            </ul>
          {/if}
          {#if item.subtasks?.length}
            <details class="checklist-preview-subtasks">
              <summary>
                {item.subtasks.length}
                {item.subtasks.length === 1 ? 'subtask' : 'subtasks'}
              </summary>
              {@render preview(item.subtasks, 1, depth + 1)}
            </details>
          {/if}
        </div>
      </li>
    {/each}
  </ol>
{/snippet}

<PageHeader
  title="Checklists"
  icon="subtasks"
  subtitle="Save a set of tasks and reuse it in any list."
  class="checklists-header"
  actions={checklists?.length ? newChecklist : undefined}
/>

<div class="checklists-content">
  <div role="status">
    {#if receipt}
      <div class="checklist-receipt">
        <Icon name="check" size={18} />
        <p>
          Added {receipt.count}
          {receipt.count === 1 ? 'task' : 'tasks'} to
          <strong>{receipt.list.title}</strong>.
        </p>
        <a
          href={'/lists/' +
            encodeURIComponent(receipt.list.reference ?? receipt.list.id) +
            (receipt.sectionId
              ? '?section=' + encodeURIComponent(receipt.sectionId)
              : '')}
        >
          View list <Icon name="move" size={16} />
        </a>
      </div>
    {/if}
  </div>
  {#if error}
    <div class="mb-4">
      <p role="alert">{error}</p>
      <button type="button" class="secondary" onclick={load}>Retry</button>
    </div>
  {/if}
  {#if checklists?.length}
    <ul class="checklist-library" role="list" aria-label="Saved checklists">
      {#each checklists as checklist (checklist.id)}
        <li class="checklist-card">
          <div class="checklist-card-heading">
            <span class="page-mark checklist-mark"><Icon name="list" size={19} /></span>
            <div class="min-w-0">
              <h2>
                <button
                  type="button"
                  class="text-left hover:underline"
                  onclick={(event) => edit(event, checklist)}
                >
                  {checklist.name}
                </button>
              </h2>
              <p>
                {checklistSummary(checklist.items)}
              </p>
            </div>
          </div>
          <div class="checklist-card-preview">
            {@render preview(checklist.items.slice(0, previewSize))}
            {#if checklist.items.length > previewSize}
              <details>
                <summary>
                  <span class="checklist-card-more">
                    Show {checklist.items.length - previewSize} more
                  </span>
                  <span class="checklist-card-less">Show less</span>
                </summary>
                {@render preview(checklist.items.slice(previewSize), previewSize + 1)}
              </details>
            {/if}
          </div>
          <div class="checklist-card-actions">
            <button
              type="button"
              class="quiet min-h-11"
              aria-label={'Edit ' + checklist.name}
              onclick={(event) => edit(event, checklist)}
            >
              <Icon name="edit" size={17} />Edit
            </button>
            <button
              type="button"
              class="secondary min-h-11"
              aria-label={'Add ' + checklist.name + ' to a list'}
              onclick={(event) => apply(event, checklist)}
            >
              <Icon name="plus" size={17} />Add to list
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {:else if checklists}
    <div class="checklist-empty">
      <span class="page-mark checklist-mark"><Icon name="subtasks" size={29} /></span>
      <h2>No checklists yet</h2>
      <p>
        Start with tasks you often do together, like packing for a trip or getting ready
        for a meeting.
      </p>
      {@render newChecklist()}
    </div>
  {:else if !error}
    <Loading kind="rows" label="Loading checklists…" count={3} />
  {/if}
</div>

{#if editor}
  <Dialog
    title={editor.original ? 'Edit checklist' : 'New checklist'}
    data-checklist-editor
    onclose={closeDialog}
  >
    <DeferredForm
      load={() => import('./ChecklistEditor.svelte')}
      loadingLabel="Loading checklist editor"
      original={editor.original}
      onsaved={saved}
      onremoved={removed}
      oncancel={closeDialog}
      onconflict={markOutdated}
    />
  </Dialog>
{:else if applying}
  <DeferredForm
    load={() => import('./ChecklistApplication.svelte')}
    loadingLabel="Loading checklist destinations"
    checklist={applying}
    onclose={closeDialog}
    onapplied={applied}
    onconflict={markOutdated}
  />
{/if}
