<script>
  import { tick, onDestroy } from 'svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import CompletionButton from './CompletionButton.svelte';
  import { completionMotion } from './completion-motion.js';
  import TaskMenu from './TaskMenu.svelte';
  import TaskIndicators from '../TaskIndicators.svelte';
  import { openTask, refresh, appState, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import {
    archiveTask,
    changeCompletion,
    momentLabel,
    taskHref,
    taskReference,
  } from './task-actions.js';

  let {
    task: suppliedTask,
    entry,
    canWrite = true,
    oncomplete,
    onopen,
    onmove,
    onremove,
    onorder,
    ondragstart,
    ondragover,
    ondrop,
    ondragend,
    ongripdown,
    reorderable = false,
    draggable = false,
    compact = false,
    rowClass = '',
    openInPanel = false,
    showMetadata = true,
  } = $props();

  let task = $derived(suppliedTask || entry?.task);
  let schedule = $derived(entry?.schedule || task?.schedule);
  let tags = $derived(entry?.tags || task?.tags || []);
  let comments = $derived(entry?.comment_count || task?.comment_count || 0);
  let subtasks = $derived(entry?.subtask_count || task?.subtask_count || 0);
  let busy = $state(false);
  let editing = $state(false);
  let titleLink = $state();
  let editRevision = $state(null);
  let editLiteral = $state(false);
  let title = $state('');
  let description = $state('');
  let error = $state('');
  let menu = $state();
  let selected = $derived(
    [task?.public_reference, task?.reference, task?.id]
      .filter(Boolean)
      .includes(appState.url.searchParams.get('task')),
  );
  let gesture;
  let swallowClick = false;
  let activation;
  onDestroy(() => clearTimeout(activation));

  function open() {
    if (onopen) onopen(task);
    else openTask(task.public_reference || task.id);
  }

  async function perform(callback) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      return await callback();
    } catch (failure) {
      error = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  async function complete(value, subtree = false, undo = false) {
    await perform(async () => {
      const updated = oncomplete
        ? await oncomplete(task, value, subtree)
        : await changeCompletion(
            { ...task, subtask_count: task.subtask_count ?? entry?.subtask_count },
            value,
            subtree,
            confirmAction,
          );
      if (undo && updated)
        toast(`${value ? 'Completed' : 'Reopened'} · ${task.title}`, () =>
          changeCompletion(updated, !value, false, confirmAction),
        );
    });
  }

  function edit() {
    title = task.title;
    description = task.description || '';
    editRevision = task.revision;
    editLiteral = false;
    editing = true;
    error = '';
  }

  async function cancelEdit() {
    editing = false;
    error = '';
    await tick();
    titleLink?.focus({ preventScroll: true });
  }

  function save(event) {
    event.preventDefault();
    perform(async () => {
      const { structuredEdit } = await import('./structured-edit.js');
      await structuredEdit(
        task,
        { revision: editRevision, title, description },
        appState.session?.prefs?.timezone,
        editLiteral,
      );
      await cancelEdit();
      refresh();
    });
  }

  function pointerdown(event) {
    if (
      !canWrite ||
      event.pointerType === 'mouse' ||
      event.target.closest('button,summary,form')
    )
      return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    swallowClick = false;
  }

  function pointerup(event) {
    const start = gesture;
    gesture = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(event.clientY - start.y) * 1.7)
      return;
    swallowClick = true;
    const prefs = appState.session.prefs;
    const swipe = dx < 0 ? prefs.swipe_left : prefs.swipe_right;
    if (swipe === 'archive') perform(() => archiveTask(task));
    else if (swipe === 'complete') complete(!task.complete, false, true);
  }

  function rowClick(event) {
    if (swallowClick) {
      event.preventDefault();
      swallowClick = false;
      return;
    }
    const title = event.target.closest('a.task-title');
    if (!title && event.target.closest('a,button,summary,form,.menu-items,dialog'))
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (!canWrite || !event.detail) {
      if (!title || openInPanel) {
        event.preventDefault();
        open();
      }
      return;
    }
    event.preventDefault();
    if (activation) {
      clearTimeout(activation);
      activation = null;
      complete(!task.complete, false, true);
      return;
    }
    activation = setTimeout(() => {
      activation = null;
      if (title && !openInPanel) title.click();
      else open();
    }, 275);
  }
</script>

{#if task}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions -->
  <article
    use:completionMotion={task}
    class={`task ${rowClass}`}
    class:is-complete={task.complete}
    class:is-child={task.parent_id}
    class:is-selected={selected}
    class:task-row-compact={compact}
    data-id={task.id}
    data-revision={task.revision}
    data-parent-id={task.parent_id || ''}
    data-complete={task.complete}
    aria-busy={busy}
    draggable={(draggable || reorderable) && canWrite && !editing}
    onclick={rowClick}
    oncontextmenu={(event) => {
      if (editing || event.target.closest('.menu-items')) return;
      clearTimeout(activation);
      activation = null;
      if (
        canWrite &&
        event.target.closest('.task-content') &&
        !event.target.closest('a:not(.task-title)')
      ) {
        event.preventDefault();
        edit();
      } else {
        menu?.showAt(event);
      }
    }}
    onkeydown={(event) => {
      if (!editing) menu?.keyboard(event);
    }}
    onpointerdown={pointerdown}
    onpointerup={pointerup}
    onpointercancel={() => {
      gesture = null;
    }}
    ondragstart={(event) => !editing && ondragstart?.(event, task)}
    ondragover={(event) => ondragover?.(event, task)}
    ondrop={(event) => ondrop?.(event, task)}
    ondragend={(event) => ondragend?.(event, task)}
  >
    {#if editing}
      {#await import('./TaskEditor.svelte')}
        <Loading kind="form" label="Loading task editor" />
      {:then editor}
        <editor.default
          originalTitle={task.title}
          bind:literal={editLiteral}
          bind:title
          bind:description
          {busy}
          {error}
          onsubmit={save}
          oncancel={cancelEdit}
          conflict={task.revision !== editRevision}
          onresolve={() => {
            editRevision = task.revision;
            error = '';
          }}
        />
      {:catch}
        <p role="alert">Could not load the task editor.</p>
        <button type="button" onclick={cancelEdit}>Cancel</button>
      {/await}
    {:else}
      <CompletionButton
        class={task.parent_id ? 'completion task-child-complete' : 'completion'}
        complete={task.complete}
        disabled={!canWrite || busy}
        aria-label={`${task.complete ? 'Reopen' : 'Complete'} ${task.title}`}
        onclick={() => complete(!task.complete)}
      />
      <div class="task-content">
        <a
          bind:this={titleLink}
          class="task-title priority-title"
          data-completion-title
          data-priority={schedule?.priority ?? task.priority ?? ''}
          href={taskHref(task)}
        >
          {task.title}
        </a>
        {#if !compact && task.description}
          <div class="task-description markdown">
            {#if task.description_html}
              {@html task.description_html}
            {:else}
              {task.description}
            {/if}
          </div>
        {/if}
        <span class="task-ref">{taskReference(task)}</span>
        {#if entry}
          <span class="task-row-context muted">
            {[entry.space, entry.list].filter(Boolean).join(' / ')}
          </span>
        {/if}
        {#if showMetadata && !compact && (tags.length || schedule?.planned || schedule?.due)}
          <div class="task-row-meta">
            {#each tags as tag}
              <span class="inbox-tag">+{typeof tag === 'string' ? tag : tag.name}</span>
            {/each}
            {#if schedule?.planned}<span class="muted">
                Planned {momentLabel(schedule.planned)}
              </span>{/if}
            {#if schedule?.due}<span class="muted">
                Due {momentLabel(schedule.due)}
              </span>{/if}
          </div>
        {/if}
      </div>
      {#if reorderable && canWrite}
        <button
          type="button"
          class="task-drag-grip"
          data-touch-order
          aria-label={`Drag to reorder ${task.title}`}
          onpointerdown={(event) => ongripdown?.(event, task)}
        >
          ⋮⋮
        </button>
      {/if}
      <TaskIndicators {subtasks} {comments} attachments={task.attachment_count} />
      <TaskMenu
        class="task-actions"
        triggerClass="task-menu"
        bind:this={menu}
        {task}
        {canWrite}
        {busy}
        {onmove}
        {onremove}
        {perform}
        onopen={open}
      >
        <button type="button" data-action="rename" onclick={edit}>
          <Icon name="edit" /> Rename inline
        </button>
        {#if onorder}
          <button
            type="button"
            data-order-up
            aria-label={`Move ${task.title} up`}
            onclick={() => onorder(task, -1)}
          >
            <Icon name="arrow-up" /> Move up
          </button>
          <button
            type="button"
            data-order-down
            aria-label={`Move ${task.title} down`}
            onclick={() => onorder(task, 1)}
          >
            <Icon name="arrow-down" /> Move down
          </button>
        {/if}
        {#if task.parent_id && onmove}<button
            type="button"
            onclick={() => onmove(task, 'parent')}
          >
            <Icon name="subtasks" /> Move to parent…
          </button>{/if}
        {#if subtasks}<button type="button" onclick={() => complete(true, true)}>
            <Icon name="check" /> Complete sub-tasks
          </button>{/if}
      </TaskMenu>
    {/if}
    {#if error && !editing}<p class="task-row-error" role="alert">{error}</p>{/if}
  </article>
{/if}
