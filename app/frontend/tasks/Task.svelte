<script>
  import { tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
  import { closeTask, navigate, refresh, appState, toast } from '../state.svelte.js';
  import Capture from './Capture.svelte';
  import Discussion from './Discussion.svelte';
  import MoveDialog from './MoveDialog.svelte';
  import ScheduleDialog from './ScheduleDialog.svelte';
  import TaskRow from './TaskRow.svelte';
  import { confirmAction } from './confirmation.svelte.js';
  import {
    archiveTask,
    changeCompletion,
    momentLabel,
    priorityNames,
    structuredEdit,
    taskHref,
    taskPath,
    taskReference,
    trashTask,
  } from './task-actions.js';

  let { id, panel = false } = $props();
  const uid = $props.id();
  const fields = [
    'reference',
    'public_reference',
    'list_id',
    'title',
    'description',
    'description_html',
    'priority',
    'comment_count',
    'subtask_count',
    'complete',
    'revision',
    'position',
  ];
  let originalTask = $state(null);
  let tree = $state(null);
  let schedule = $state(null);
  let tags = $state([]);
  let sectionId = $state(null);
  let loading = $state(true);
  let treeLoading = $state(true);
  let error = $state('');
  let treeError = $state('');
  let notice = $state('');
  let problem = $state('');
  let busy = $state(false);
  let editing = $state(false);
  let editTitle = $state('');
  let editDescription = $state('');
  let editRevision = $state(null);
  let editFocus = $state();
  let descriptionFocus = $state();
  let addChild = $state(false);
  let showSchedule = $state(false);
  let showMove = $state('');
  let showTags = $state(false);
  let tagDraft = $state('');
  let tagRevision = $state(null);
  let showActivity = $state(false);
  let activity = $state([]);
  let activityCursor = $state(null);
  let activityError = $state('');
  let showExport = $state(false);
  let showBreakdown = $state(false);
  let showReferences = $state(false);
  let assist = $state(false);
  let exportDialog = $state();
  let menu = $state();
  let originalId = '';
  let retryCount = $state(0);

  let rootPath = $derived(taskPath(id));
  let rootRow = $derived(tree?.items.find((row) => row.id === tree.root_id));
  let task = $derived(
    originalTask && { ...originalTask, ...rootRow, section_id: sectionId },
  );
  let writable = $state(false);
  let canWrite = $derived(Boolean(task) && writable);
  let list = $derived(
    appState.session?.lists?.find(({ id: key }) => key === task?.list_id),
  );
  let space = $derived(
    appState.session?.spaces?.find(({ id: key }) => key === list?.workspace_id),
  );
  let crumbs = $derived(
    tree?.context?.breadcrumbs?.filter((crumb) => crumb.id !== task?.id) || [],
  );
  let children = $derived(tree?.items.filter((item) => item.id !== task?.id) || []);
  let byParent = $derived(Map.groupBy(children, (child) => child.parent_id));
  let leafTasks = $derived(children.filter((child) => !byParent.has(child.id)));
  let prefix = $derived(
    task ? `todoer:${appState.session?.account_id}:edit:${task.id}` : '',
  );

  $effect(() => {
    const reference = id;
    const path = rootPath;
    appState.revision;
    retryCount;
    const controller = new AbortController();
    if (reference !== originalId) {
      originalId = reference;
      originalTask = tree = schedule = null;
      tags = [];
      sectionId = null;
      editing = addChild = showSchedule = showTags = showActivity = showExport = false;
      showMove = notice = problem = '';
      showBreakdown = showReferences = false;
    }
    loading = true;
    treeLoading = true;
    error = treeError = '';
    api(path + '/details', 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        originalTask = value.task;
        schedule = value.schedule;
        tags = value.tags;
        sectionId = value.section_id;
        writable = value.writable;
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    requestTree(path, null, controller.signal);
    return () => controller.abort();
  });

  $effect(() => {
    if (!editing || !prefix) return;
    const draft = {
      title: editTitle,
      description: editDescription,
      revision: editRevision,
    };
    try {
      localStorage.setItem(prefix, JSON.stringify(draft));
    } catch {
      /* Storage may be disabled. */
    }
  });

  $effect(() => {
    if (!canWrite) return;
    const controller = new AbortController();
    api('/assist/status', 'GET', undefined, {}, controller.signal)
      .then(({ enabled }) => {
        if (!controller.signal.aborted) assist = enabled;
      })
      .catch(() => {});
    return () => controller.abort();
  });

  $effect(() => {
    if (exportDialog && !exportDialog.open) exportDialog.showModal();
  });

  async function requestTree(path, cursor, signal) {
    treeLoading = true;
    treeError = '';
    try {
      const value = await api(
        `${path}/subtree/query`,
        'POST',
        { limit: 100, fields, cursor },
        {},
        signal,
      );
      if (signal?.aborted || path !== rootPath) return;
      tree = cursor ? { ...value, items: [...tree.items, ...value.items] } : value;
    } catch (failure) {
      if (!signal?.aborted && path === rootPath) treeError = failure.message;
    } finally {
      if (!signal?.aborted && path === rootPath) treeLoading = false;
    }
  }

  function goBack() {
    if (panel) closeTask();
    else
      navigate(
        task?.parent_id
          ? taskPath(task.parent_id)
          : list
            ? `/lists/${encodeURIComponent(list.reference || list.id)}`
            : '/',
      );
  }

  function byMenu(callback) {
    if (menu) menu.open = false;
    callback();
  }

  async function run(callback) {
    if (busy) return;
    busy = true;
    problem = '';
    try {
      return await callback();
    } catch (failure) {
      problem = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  async function openEditor(field = 'title') {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(prefix));
    } catch {
      /* Storage may be disabled. */
    }
    editTitle = saved?.title ?? task.title;
    editDescription = saved?.description ?? task.description;
    editRevision = saved?.revision ?? task.revision;
    editing = true;
    problem = '';
    await tick();
    (field === 'description' ? descriptionFocus : editFocus)?.focus();
  }

  function discardEdit() {
    editing = false;
    problem = '';
    try {
      localStorage.removeItem(prefix);
    } catch {
      /* Storage may be disabled. */
    }
  }

  function saveEdit(event) {
    event.preventDefault();
    run(async () => {
      const updated = await structuredEdit(
        task,
        { revision: editRevision, title: editTitle, description: editDescription },
        appState.session?.prefs?.timezone,
      );
      discardEdit();
      originalTask = { ...originalTask, ...updated };
      tree = null;
      notice = 'Task updated.';
      refresh();
    });
  }

  function saveTags(event) {
    event.preventDefault();
    run(async () => {
      const names = tagDraft
        .split(',')
        .map((name) => name.trim().replace(/^\+/, ''))
        .filter(Boolean);
      await api(`${taskPath(task.id)}/tags`, 'PUT', {
        revision: tagRevision,
        tags: names,
      });
      showTags = false;
      refresh();
    });
  }

  function openTags() {
    tagDraft = tags.map(({ name }) => name).join(', ');
    tagRevision = task.revision;
    showTags = true;
  }

  function copy(text, message) {
    run(async () => {
      await navigator.clipboard.writeText(text);
      toast(message);
    });
  }

  async function loadActivity(before) {
    showActivity = true;
    activityError = '';
    try {
      const page = await api(
        `${taskPath(task.id)}/activity${before ? `?before=${before}` : ''}`,
      );
      activity = before ? [...activity, ...page.items] : page.items;
      activityCursor = page.next_before;
    } catch (failure) {
      activityError = failure.message;
    }
  }

  function undoActivity(item) {
    run(async () => {
      await api(`/history/${item.sequence}/undo`, 'POST', {
        revision: item.undo_revision,
      });
      refresh();
      await loadActivity();
    });
  }

  function changeRootCompletion(complete, subtree = false) {
    run(async () => {
      await changeCompletion(task, complete, subtree, confirmAction);
    });
  }

  async function orderChild(child, direction) {
    const group = byParent.get(child.parent_id) || [];
    const from = group.findIndex(({ id }) => id === child.id);
    const to = from + direction;
    if (to < 0 || to >= group.length) return;
    if (tree.next_cursor) {
      problem = 'Load the remaining sub-tasks before changing their order.';
      return;
    }
    const ids = group.map(({ id }) => id);
    [ids[from], ids[to]] = [ids[to], ids[from]];
    await run(async () => {
      await api(`/lists/${encodeURIComponent(task.list_id)}/task-order`, 'POST', {
        parent_id: child.parent_id,
        revision: tree.snapshot.list_revision,
        ids,
      });
      refresh();
    });
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      document.querySelector('dialog[open]')
    )
      return;
    if (menu?.open) menu.open = false;
    else if (panel && !editing) closeTask();
  }}
/>

{#snippet childRows(items)}
  <ol data-children>
    {#each items as child (child.id)}
      <li class="task-page-child" data-child-id={child.id} data-complete={child.complete}>
        <TaskRow
          task={child}
          {canWrite}
          onorder={orderChild}
          onmove={(item, mode) => {
            showMove = { task: item, mode: mode || 'task' };
          }}
        />
        {#if byParent.has(child.id)}{@render childRows(byParent.get(child.id))}{/if}
      </li>
    {/each}
  </ol>
{/snippet}

{#snippet content()}
  {#if !task && loading}
    <div class="loading-skeleton" role="status" aria-label="Loading task">
      <span class="loading-spinner"></span>
    </div>
  {/if}
  {#if error}
    <p role="alert">
      Could not open this task. {error}
      <button
        type="button"
        onclick={() => {
          retryCount++;
        }}
      >
        Retry
      </button>
    </p>
  {/if}
  {#if task}
    <section
      class="task-page"
      data-task-page
      data-task-id={task.id}
      data-revision={task.revision}
      data-list-id={task.list_id}
      data-can-write={canWrite}
      data-complete={task.complete}
    >
      <nav class="breadcrumbs" aria-label="Task location">
        <a href="/">Inbox</a>
        {#if space}<span aria-hidden="true">/</span><a
            href={`/workspaces/${encodeURIComponent(space.reference || space.id)}`}
          >
            @{space.slug || space.title}
          </a>{/if}
        {#if list}<span aria-hidden="true">/</span><a
            href={`/lists/${encodeURIComponent(list.reference || list.id)}`}
          >
            #{list.slug || list.title}
          </a>{/if}
        {#each crumbs as crumb (crumb.id)}
          <span aria-hidden="true">/</span><a
            href={taskPath(crumb.reference || crumb.id)}
          >
            {crumb.title || crumb.reference}
          </a>
        {/each}
      </nav>
      <div class="task-page-heading">
        <button
          type="button"
          class="task-page-complete"
          data-root-complete
          aria-label={task.complete ? 'Reopen task' : 'Complete task'}
          aria-pressed={task.complete}
          disabled={!canWrite || busy}
          onclick={() => changeRootCompletion(!task.complete)}
        >
          {#if task.complete}<Icon name="check" size={14} />{/if}
        </button>
        <h1>
          <button
            type="button"
            class="task-title-display"
            data-edit-title
            disabled={!canWrite}
            onclick={() => openEditor()}
          >
            {task.title}
          </button>
        </h1>
        <button
          type="button"
          class="entity-reference"
          title="Copy task reference"
          onclick={() => copy(taskReference(task), 'Task reference copied.')}
        >
          {taskReference(task)}
        </button>
        <details class="task-actions task-context-menu" bind:this={menu}>
          <summary aria-label="Task actions"><Icon name="more" /></summary>
          <div class="menu-items">
            {#if canWrite}
              <button type="button" onclick={() => byMenu(openEditor)}>Edit task…</button>
              <button
                type="button"
                onclick={() => byMenu(() => changeRootCompletion(true, true))}
              >
                Complete all sub-tasks
              </button>
              <button
                type="button"
                onclick={() =>
                  byMenu(() => {
                    showMove = { task, mode: 'task' };
                  })}
              >
                Move task and sub-tasks…
              </button>
              <button
                type="button"
                onclick={() =>
                  byMenu(() => {
                    showMove = { task, mode: 'parent' };
                  })}
              >
                Move to parent…
              </button>
              <button type="button" onclick={() => byMenu(openTags)}>Edit tags…</button>
            {/if}
            <button
              type="button"
              onclick={() =>
                byMenu(() => {
                  showExport = true;
                })}
            >
              Export…
            </button>
            <button
              type="button"
              onclick={() =>
                byMenu(() =>
                  copy(
                    new URL(taskHref(task), location.origin).href,
                    'Permalink copied.',
                  ),
                )}
            >
              Copy permalink
            </button>
            <button
              type="button"
              onclick={() =>
                byMenu(() => {
                  showReferences = true;
                })}
            >
              References…
            </button>
            <button type="button" onclick={() => byMenu(() => loadActivity())}>
              Activity
            </button>
            {#if canWrite}
              <button
                type="button"
                onclick={() =>
                  byMenu(() =>
                    run(async () => {
                      await archiveTask(task);
                      goBack();
                    }),
                  )}
              >
                Archive task
              </button>
              <button
                type="button"
                data-trash
                onclick={() =>
                  byMenu(() =>
                    run(async () => {
                      if (await trashTask(task, confirmAction)) goBack();
                    }),
                  )}
              >
                Move to trash…
              </button>
            {/if}
          </div>
        </details>
      </div>
      {#if task.complete}
        <button
          type="button"
          class="task-completion-label"
          onclick={() => loadActivity()}
        >
          Completed · View activity
        </button>
      {/if}
      <button
        type="button"
        class="task-due-summary"
        data-task-due
        disabled={!schedule}
        onclick={() => {
          showSchedule = true;
        }}
      >
        <span
          class="task-priority-summary"
          data-priority={schedule?.schedule.priority ?? ''}
        >
          <Icon name="flag" />{schedule?.schedule.priority != null
            ? priorityNames[schedule.schedule.priority]
            : 'Planning'}
        </span>
        {#if schedule?.schedule.planned}<span class="task-date-summary">
            Planned {momentLabel(schedule.schedule.planned)}
          </span>{/if}
        {#if schedule?.schedule.due}<span class="task-date-summary">
            Due {momentLabel(schedule.schedule.due)}
          </span>{/if}
        {#if schedule?.duration_minutes != null}<span>
            {schedule.duration_minutes} min
          </span>{/if}
      </button>
      {#if tags.length}
        <ul class="task-tags" aria-label="Task tags">
          {#each tags as tag (tag.id)}<li class="inbox-tag">+{tag.name}</li>{/each}
        </ul>
      {/if}
      {#if notice}<p role="status">{notice}</p>{/if}
      {#if problem}<p role="alert">{problem}</p>{/if}
      {#if showTags}
        <form class="entry-form" onsubmit={saveTags}>
          <label>Tags, separated by commas<input bind:value={tagDraft} /></label>
          <div class="inline-actions">
            <button
              type="button"
              onclick={() => {
                showTags = false;
              }}
            >
              Cancel
            </button>
            <button type="submit" class="primary" disabled={busy}>Save tags</button>
          </div>
        </form>
      {/if}
      {#if editing}
        <form
          class="entry-form"
          data-brief-form
          onsubmit={saveEdit}
          onkeydown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              editing = false;
            }
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }
          }}
        >
          <label for={`${uid}-title`}>Task title</label>
          <textarea
            id={`${uid}-title`}
            name="title"
            required
            maxlength="500"
            rows="1"
            bind:value={editTitle}
            bind:this={editFocus}></textarea>
          <label for={`${uid}-description`}>Description, Markdown supported</label>
          <textarea
            id={`${uid}-description`}
            name="description"
            rows="4"
            maxlength="100000"
            bind:value={editDescription}
            bind:this={descriptionFocus}></textarea>
          <div class="task-page-actions">
            <button type="submit" class="primary" disabled={busy}>Save changes</button>
            <button
              type="button"
              onclick={() => {
                editing = false;
              }}
            >
              Close editor
            </button>
            {#if editRevision !== task.revision}<button
                type="button"
                onclick={() => {
                  editRevision = task.revision;
                  problem = '';
                }}
              >
                Use latest revision with my draft
              </button>{/if}
            <button type="button" onclick={discardEdit}>Discard draft</button>
          </div>
        </form>
      {:else}
        <section class="task-page-brief" aria-label="Task description">
          <div class="markdown" data-saved-description>
            {#if task.description_html}{@html task.description_html}{:else}{task.description}{/if}
          </div>
          {#if canWrite}<button
              type="button"
              class="min-h-11"
              data-edit-description
              onclick={() => openEditor('description')}
            >
              {task.description ? 'Edit description' : 'Add description'}
            </button>{/if}
        </section>
      {/if}
      <section class="task-page-checklist" aria-label="Sub-tasks" aria-busy={treeLoading}>
        <div class="section-heading">
          <h2>Sub-tasks</h2>
          {#if leafTasks.length}<span data-child-progress>
              {leafTasks.filter(({ complete }) => complete).length} / {leafTasks.length}
            </span>{/if}
        </div>
        {#if treeError}<p role="alert">
            {treeError}
            <button type="button" onclick={() => requestTree(rootPath, null)}>
              Reload sub-tasks
            </button>
          </p>{/if}
        {#if treeLoading && !tree}<div
            class="loading-skeleton"
            role="status"
            aria-label="Loading sub-tasks"
          >
            <span class="loading-spinner"></span>
          </div>{/if}
        {#if children.length}{@render childRows(byParent.get(task.id) || [])}{/if}
        {#if tree?.next_cursor}<button
            type="button"
            class="min-h-11"
            disabled={treeLoading}
            onclick={() => requestTree(rootPath, tree.next_cursor)}
          >
            Load more sub-tasks
          </button>{/if}
        {#if canWrite}
          {#if addChild}
            <Capture
              listId={task.list_id}
              parentId={task.id}
              inline
              onclose={() => {
                addChild = false;
              }}
            />
          {:else}
            <button
              type="button"
              class="add-action"
              data-child-composer
              onclick={() => {
                addChild = true;
              }}
            >
              <Icon name="plus" /> Add sub-task
            </button>
          {/if}
        {/if}
        {#if assist && canWrite}
          <button
            type="button"
            class="add-action"
            onclick={() => {
              showBreakdown = true;
            }}
          >
            <Icon name="sparkles" /> AI breakdown…
          </button>
        {/if}
      </section>
      {#key task.id}<Discussion taskId={task.id} onchanged={refresh} />{/key}
      {#if showReferences}
        {#await import('./TaskReferences.svelte') then module}
          <module.default
            {task}
            {canWrite}
            onclose={() => {
              showReferences = false;
            }}
          />
        {/await}
      {/if}
      {#if showActivity}
        <section class="task-activity" aria-label="Task activity">
          <div class="section-heading">
            <h2>Activity</h2>
            <button
              type="button"
              onclick={() => {
                showActivity = false;
              }}
            >
              Close activity
            </button>
          </div>
          {#if activityError}<p role="alert">{activityError}</p>{/if}
          <ol>
            {#each activity as item (item.sequence)}
              <li>
                <span>
                  {item.actions
                    ?.map((action) => action.replaceAll('_', ' '))
                    .join(', ') || item.kind} · {item.title}
                </span>
                {#if item.occurred_at}<time
                    datetime={new Date(item.occurred_at * 1000).toISOString()}
                  >
                    {new Date(item.occurred_at * 1000).toLocaleString()}
                  </time>{/if}
                {#if canWrite && item.undo_revision}<button
                    type="button"
                    class="min-h-11"
                    onclick={() => undoActivity(item)}
                    disabled={busy}
                  >
                    Undo
                  </button>{/if}
              </li>
            {/each}
          </ol>
          {#if activityCursor}<button
              type="button"
              class="min-h-11"
              onclick={() => loadActivity(activityCursor)}
            >
              Load more activity
            </button>{/if}
        </section>
      {/if}
    </section>
    {#if showSchedule && schedule}<ScheduleDialog
        {task}
        initial={schedule}
        {canWrite}
        onclose={() => {
          showSchedule = false;
        }}
      />{/if}
    {#if showMove}<MoveDialog
        {...showMove}
        onclose={() => {
          showMove = '';
        }}
      />{/if}
    {#if showBreakdown}
      {#await import('./Breakdown.svelte') then module}
        <module.default
          taskId={task.id}
          onclose={() => {
            showBreakdown = false;
          }}
        />
      {/await}
    {/if}
    {#if showExport}
      <dialog
        class="export-dialog"
        bind:this={exportDialog}
        aria-label="Export task"
        oncancel={(event) => {
          event.preventDefault();
          showExport = false;
        }}
      >
        <h2>Export task</h2>
        <ul>
          {#each ['txt', 'csv', 'tsv', 'json', 'pdf'] as format (format)}
            <li>
              <a
                class="min-h-11"
                href={`/api/v1/reports/export?kind=task&id=${encodeURIComponent(task.id)}&format=${format}`}
              >
                {format.toUpperCase()}
              </a>
            </li>
          {/each}
        </ul>
        <button
          type="button"
          class="min-h-11"
          onclick={() => {
            showExport = false;
          }}
        >
          Close
        </button>
      </dialog>
    {/if}
  {/if}
{/snippet}

{#if panel}
  <aside class="planning-detail-panel" aria-label="Task details">
    <div class="planning-detail-toolbar">
      <strong>Task details</strong>
      {#if task}<a href={taskHref(task)} class="min-h-11" aria-label="Open full task">
          <Icon name="open" /> Open full task
        </a>{/if}
      <button
        type="button"
        class="planning-detail-dismiss min-h-11"
        aria-label="Close task details"
        onclick={closeTask}
      >
        <Icon name="close" />
      </button>
    </div>
    <div class="planning-detail-content" aria-busy={loading}>{@render content()}</div>
  </aside>
{:else}
  {@render content()}
{/if}
