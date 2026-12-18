<script>
  import { tick, onDestroy } from 'svelte';
  import Icon from '../Icon.svelte';
  import { openTask, refresh, appState, toast } from '../state.svelte.js';
  import { confirmAction } from './confirmation.svelte.js';
  import {
    archiveTask,
    changeCompletion,
    momentLabel,
    structuredEdit,
    taskHref,
    taskReference,
    trashTask,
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
  } = $props();

  const uid = $props.id();
  let task = $derived(suppliedTask || entry?.task);
  let schedule = $derived(entry?.schedule || task?.schedule);
  let tags = $derived(entry?.tags || task?.tags || []);
  let comments = $derived(entry?.comment_count || task?.comment_count || 0);
  let subtasks = $derived(entry?.subtask_count || task?.subtask_count || 0);
  let busy = $state(false);
  let editing = $state(false);
  let editInput = $state();
  let editRevision = $state(null);
  let title = $state('');
  let description = $state('');
  let error = $state('');
  let menu = $state();
  let menuOpen = $state(false);
  let gesture;
  let swallowClick = false;
  let activation;
  onDestroy(() => clearTimeout(activation));

  function open() {
    if (onopen) onopen(task);
    else openTask(task.public_reference || task.id);
  }

  function action(callback) {
    if (menu) menu.open = false;
    return callback();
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

  async function edit() {
    title = task.title;
    description = task.description;
    editRevision = task.revision;
    editing = true;
    error = '';
    await tick();
    editInput?.focus();
    editInput?.select();
  }

  function save(event) {
    event.preventDefault();
    perform(async () => {
      await structuredEdit(
        task,
        { revision: editRevision, title, description },
        appState.session?.prefs?.timezone,
      );
      editing = false;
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
    if (!title && event.target.closest('a,button,summary,form,.menu-items')) return;
    if (
      !canWrite ||
      !event.detail ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      if (!title) open();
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
      if (title) title.click();
      else open();
    }, 275);
  }

  $effect(() => {
    if (!menuOpen || !menu) return;
    const controller = new AbortController();
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (!menu.contains(event.target)) menu.open = false;
      },
      { signal: controller.signal },
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') menu.open = false;
      },
      { signal: controller.signal },
    );
    return () => controller.abort();
  });
</script>

{#if task}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_noninteractive_element_interactions -->
  <article
    class={`task ${rowClass}`}
    class:is-complete={task.complete}
    class:is-child={task.parent_id}
    class:task-row-compact={compact}
    data-id={task.id}
    data-revision={task.revision}
    data-parent-id={task.parent_id || ''}
    data-complete={task.complete}
    aria-busy={busy}
    draggable={(draggable || reorderable) && canWrite && !editing}
    onclick={rowClick}
    oncontextmenu={(event) => {
      if (canWrite && event.target.closest('.task-content')) {
        event.preventDefault();
        edit();
      }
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
      <form
        class="entry-form inline-task-editor"
        onsubmit={save}
        onkeydown={(event) => {
          if (event.key === 'Escape') {
            editing = false;
            error = '';
          }
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter')
            event.currentTarget.requestSubmit();
        }}
      >
        <label for={`${uid}-title`} class="sr-only">Task title</label>
        <input
          id={`${uid}-title`}
          name="title"
          bind:this={editInput}
          bind:value={title}
          required
          maxlength="500"
        />
        <label for={`${uid}-description`} class="sr-only">Task description</label>
        <textarea
          id={`${uid}-description`}
          name="description"
          bind:value={description}
          rows="2"
          maxlength="100000"></textarea>
        <div class="inline-actions">
          <button
            type="button"
            onclick={() => {
              editing = false;
              error = '';
            }}
          >
            Cancel
          </button>
          <button type="submit" class="primary" disabled={busy}>Save</button>
          {#if task.revision !== editRevision}
            <button
              type="button"
              onclick={() => {
                editRevision = task.revision;
                error = '';
              }}
            >
              Use latest revision with my draft
            </button>
          {/if}
        </div>
      </form>
    {:else}
      <button
        type="button"
        class="completion"
        disabled={!canWrite || busy}
        aria-label={`${task.complete ? 'Reopen' : 'Complete'} ${task.title}`}
        aria-pressed={task.complete}
        onclick={() => complete(!task.complete)}
      >
        {#if task.complete}<Icon name="check" size={14} />{/if}
      </button>
      <div class="task-content">
        <a
          class="task-title priority-title"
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
        {#if !compact && (tags.length || schedule?.planned || schedule?.due)}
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
      {#if subtasks || comments || task.attachment_count}
        <span class="task-indicators">
          {#each [[subtasks, 'subtask', 'subtasks'], [comments, 'comment', 'comment'], [task.attachment_count, 'attachment', 'upload']] as [count, label, icon] (label)}
            {#if count}
              <span
                class={`task-row-count task-${label}-count`}
                role="img"
                aria-label={`${count} ${label}${count === 1 ? '' : 's'}`}
              >
                <Icon name={icon} size={16} /><span aria-hidden="true">{count}</span>
              </span>
            {/if}
          {/each}
        </span>
      {/if}
      <details
        class="task-actions"
        bind:this={menu}
        ontoggle={(event) => {
          menuOpen = event.currentTarget.open;
        }}
      >
        <summary class="task-menu" aria-label={`Actions for ${task.title}`}>
          <Icon name="more" />
        </summary>
        <div class="menu-items">
          <button type="button" data-action="edit" onclick={() => action(open)}>
            <Icon name="open" /> Open details
          </button>
          <a
            href={`/api/v1/reports/export?kind=task&id=${encodeURIComponent(task.id)}&format=pdf`}
            onclick={() => {
              menu.open = false;
            }}
          >
            <Icon name="download" /> Export PDF
          </a>
          {#if canWrite}
            <button type="button" data-action="rename" onclick={() => action(edit)}>
              Rename inline
            </button>
            {#if onorder}
              <button
                type="button"
                data-order-up
                aria-label={`Move ${task.title} up`}
                onclick={() => action(() => onorder(task, -1))}
              >
                Move up
              </button>
              <button
                type="button"
                data-order-down
                aria-label={`Move ${task.title} down`}
                onclick={() => action(() => onorder(task, 1))}
              >
                Move down
              </button>
            {/if}
            {#if onmove}
              <button
                type="button"
                data-task-move-open={task.id}
                onclick={() => action(() => onmove(task))}
              >
                Move to list or section…
              </button>
              {#if task.parent_id}<button
                  type="button"
                  onclick={() => action(() => onmove(task, 'parent'))}
                >
                  Move to parent…
                </button>{/if}
            {/if}
            {#if subtasks}<button
                type="button"
                onclick={() => action(() => complete(true, true))}
              >
                Complete sub-tasks
              </button>{/if}
            <button
              type="button"
              onclick={() => action(() => perform(() => archiveTask(task)))}
            >
              Archive task
            </button>
            <button
              type="button"
              data-trash
              onclick={() =>
                action(() =>
                  perform(() =>
                    onremove ? onremove(task) : trashTask(task, confirmAction),
                  ),
                )}
            >
              <Icon name="trash" /> Move to trash…
            </button>
          {/if}
        </div>
      </details>
    {/if}
    {#if error}<p class="task-row-error" role="alert">{error}</p>{/if}
  </article>
{/if}
