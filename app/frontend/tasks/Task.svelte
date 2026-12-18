<script>
  import { formKeys } from '../forms.js';
  import FormActions from '../FormActions.svelte';
  import { structuredEdit } from './structured-edit.js';
  import DeferredForm from '../DeferredForm.svelte';
  import Export from '../organization/Export.svelte';
  import { tick } from 'svelte';
  import { api } from '../api.js';
  import Dialog from '../Dialog.svelte';
  import EmptyState from '../EmptyState.svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Menu from '../Menu.svelte';
  import {
    closeTask,
    openTask,
    navigate,
    refresh,
    appState,
    toast,
  } from '../state.svelte.js';
  import Discussion from './Discussion.svelte';
  import TaskPanel from './TaskPanel.svelte';
  import TaskEditor from './TaskEditor.svelte';
  import TaskRow from './TaskRow.svelte';
  import { confirmAction } from '../confirmation.svelte.js';
  import { prepareSound, playCompletion } from './completion-sound.js';
  import {
    archiveTask,
    changeCompletion,
    momentLabel,
    priorityNames,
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
  let problem = $state('');
  let busy = $state(false);
  let editing = $state(false);
  let editTitle = $state('');
  let editDescription = $state('');
  let editRevision = $state(null);
  let editLiteral = $state(false);
  let editFocus = $state('title');
  let titleButton = $state();
  let addChild = $state(false);
  let childButton = $state();
  let checklist = $state();
  let showSchedule = $state('');
  let detailsTab = $state('');
  let activityLoading = $state(false);
  let settingsToggle = $state();
  const detailTabs = [
    { label: 'Planning', icon: 'calendar' },
    { label: 'Tags', icon: 'link' },
    { label: 'Activity', icon: 'clock' },
  ];
  let showMove = $state('');
  let showTags = $state(false);
  let tagDraft = $state('');
  let tagRevision = $state(null);
  let activity = $state([]);
  let activityCursor = $state(null);
  let activityError = $state('');
  let showExport = $state(false);
  let showBreakdown = $state(false);
  let showReferences = $state(false);
  let assist = $state(false);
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
  let parent = $derived(crumbs.at(-1));
  let children = $derived(tree?.items.filter((item) => item.id !== task?.id) || []);
  let byParent = $derived(Map.groupBy(children, (child) => child.parent_id));
  let leafTasks = $derived(children.filter((child) => !byParent.has(child.id)));
  let completedChildren = $derived(leafTasks.filter(({ complete }) => complete).length);
  let timing = $derived(schedule?.schedule);
  let priority = $derived(timing ? timing.priority : task?.priority);
  let planned = $derived(timing?.planned);
  let due = $derived(timing?.due);
  let dates = $derived([
    {
      label: 'Planned',
      icon: 'calendar',
      value: planned && dateLabel(planned),
      empty: 'Set planned date',
    },
    { label: 'Due', icon: 'flag', value: due && dateLabel(due), empty: 'Set due date' },
    {
      label: 'Duration',
      icon: 'clock',
      value: schedule?.duration_minutes != null ? `${schedule.duration_minutes} min` : '',
      empty: 'Set duration',
    },
  ]);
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
      editing = addChild = showTags = showExport = false;
      showMove = showSchedule = detailsTab = problem = '';
      activity = [];
      activityCursor = null;
      activityLoading = false;
      showBreakdown = showReferences = false;
    }
    loading = true;
    treeLoading = true;
    error = treeError = '';
    api(path + '/details', 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        originalTask = value.task;
        if (value.task.public_reference && value.task.public_reference !== reference) {
          const url = new URL(location.href);
          if (!panel && url.pathname === path) {
            url.pathname = taskHref(value.task);
            navigate(url, true);
          } else if (panel && url.searchParams.get('task') === reference) {
            url.searchParams.set('task', value.task.public_reference);
            navigate(url, true);
          }
        }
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
      literal: editLiteral,
    };
    try {
      if (
        task &&
        draft.title === task.title &&
        draft.description === (task.description || '')
      )
        localStorage.removeItem(prefix);
      else localStorage.setItem(prefix, JSON.stringify(draft));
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
    if (panel || !detailsTab) return;
    appState.taskDocked = true;
    return () => {
      appState.taskDocked = false;
    };
  });

  $effect(() => {
    if (detailsTab === 'Activity') loadActivity();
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
        crumbs.length
          ? taskPath(crumbs.at(-1).public_reference)
          : list
            ? `/lists/${encodeURIComponent(list.reference)}`
            : '/',
      );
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

  function openEditor(field = 'title') {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(prefix));
    } catch {
      /* Storage may be disabled. */
    }
    editLiteral = saved?.literal ?? false;
    editTitle = saved?.title ?? task.title;
    editDescription = saved?.description ?? task.description ?? '';
    editRevision = saved?.revision ?? task.revision;
    editing = true;
    problem = '';
    editFocus = field;
  }

  async function closeEditor() {
    editing = false;
    problem = '';
    await tick();
    titleButton?.focus({ preventScroll: true });
  }

  function discardEdit() {
    closeEditor();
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
        editLiteral,
      );
      discardEdit();
      originalTask = { ...originalTask, ...updated };
      if (rootRow) Object.assign(rootRow, updated);
      toast('Task updated.');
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
    const taskId = task.id;
    activityLoading = true;
    activityError = '';
    try {
      const page = await api(
        `${taskPath(taskId)}/activity${before ? `?before=${before}` : ''}`,
      );
      if (task?.id !== taskId) return;
      activity = before ? [...activity, ...page.items] : page.items;
      activityCursor = page.next_before;
    } catch (failure) {
      if (task?.id === taskId) activityError = failure.message;
    } finally {
      if (task?.id === taskId) activityLoading = false;
    }
  }

  function closeDetails() {
    detailsTab = '';
    settingsToggle?.focus();
  }

  function openParent(event) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    openTask(parent.public_reference || parent.id);
  }

  function jumpToSubtasks() {
    checklist?.focus({ preventScroll: true });
    checklist?.scrollIntoView({ block: 'start' });
  }

  function planning(field = 'Planning') {
    if (panel) showSchedule = field;
    else detailsTab = 'Planning';
  }

  function editTags() {
    detailsTab = 'Tags';
    openTags();
  }

  function dateLabel(moment) {
    if (moment.kind !== 'date') return momentLabel(moment);
    const date = new Date(`${moment.date}T00:00:00Z`);
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  function setPriority(value) {
    if (!schedule || value === (priority ?? null) || !canWrite) return;
    run(async () => {
      const updated = await api(`${taskPath(task.id)}/schedule`, 'PUT', {
        revision: schedule.task_revision,
        schedule: { ...timing, priority: value },
        duration_minutes: schedule.duration_minutes,
      });
      schedule = { ...schedule, ...updated };
      refresh();
    });
  }

  function undoActivity(item) {
    run(async () => {
      const changesCompletion = item.actions.some(
        (action) => action === 'completed' || action === 'reopened',
      );
      if (changesCompletion) prepareSound();
      const updated = await api(`/history/${item.sequence}/undo`, 'POST', {
        revision: item.undo_revision,
      });
      if (changesCompletion) playCompletion(updated.complete);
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
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (event.target.closest('input, textarea, select, [contenteditable]')) return;
    if (event.key === 'Escape') {
      if (editing) closeEditor();
      else if (detailsTab) closeDetails();
      else if (panel) closeTask();
      return;
    }
    if (
      !canWrite ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      (panel && !event.target.closest('.task-panel'))
    )
      return;
    if (event.key === 'e') {
      event.preventDefault();
      openEditor();
    } else if (event.key === 'n') {
      event.preventDefault();
      addChild = true;
    } else if (event.key === 'x') {
      event.preventDefault();
      changeRootCompletion(!task.complete);
    }
  }}
/>

{#snippet childRows(items)}
  <ol data-children>
    {#each items as child (child.id)}
      <li class="task-page-child" data-child-id={child.id} data-complete={child.complete}>
        <TaskRow
          task={child}
          openInPanel={panel}
          showMetadata={false}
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

{#snippet reference()}
  <button
    type="button"
    class="entity-reference"
    data-copy-task-reference={taskReference(task)}
    title="Copy task reference"
    onclick={() => copy(taskReference(task), 'Task reference copied.')}
  >
    {taskReference(task)}
  </button>
{/snippet}

{#snippet subtasksShortcut()}
  <button
    type="button"
    class="task-panel-subtasks"
    aria-label="Jump to sub-tasks"
    title="Jump to sub-tasks"
    aria-controls={`${uid}-subtasks`}
    onclick={jumpToSubtasks}
  >
    <Icon name="subtasks" size={15} /> <span>Sub-tasks</span>
  </button>
{/snippet}

{#snippet actions()}
  <Menu
    class="task-actions task-context-menu"
    triggerClass="task-menu"
    label="Task actions"
    bind:this={menu}
  >
    {#if canWrite}
      <button type="button" onclick={() => openEditor()}>
        <Icon name="edit" /> Edit task…
      </button>
      {#if children.length}
        <button type="button" onclick={() => changeRootCompletion(true, true)}>
          <Icon name="check" /> Complete all sub-tasks
        </button>
      {/if}
      <button type="button" onclick={() => (showMove = { task, mode: 'task' })}>
        <Icon name="move" /> Move task and sub-tasks…
      </button>
      <button type="button" onclick={() => (showMove = { task, mode: 'parent' })}>
        <Icon name="subtasks" /> Move to parent…
      </button>
      <button type="button" onclick={editTags}><Icon name="edit" /> Edit tags…</button>
    {/if}
    <button type="button" onclick={() => (detailsTab = 'Planning')}>
      <Icon name="adjustments" /> Task settings…
    </button>
    <button type="button" onclick={() => (showExport = true)}>
      <Icon name="download" /> Export…
    </button>
    <button
      type="button"
      onclick={() =>
        copy(new URL(taskHref(task), location.origin).href, 'Permalink copied.')}
    >
      <Icon name="link" /> Copy permalink
    </button>
    <button type="button" onclick={() => (showReferences = true)}>
      <Icon name="link" /> References…
    </button>
    <button type="button" onclick={() => (detailsTab = 'Activity')}>
      <Icon name="clock" /> Activity
    </button>
    {#if canWrite}
      <button
        type="button"
        onclick={() =>
          run(async () => {
            await archiveTask(task);
            goBack();
          })}
      >
        <Icon name="archive-box" /> Archive task
      </button>
      <button
        type="button"
        data-trash
        onclick={() =>
          run(async () => {
            if (await trashTask(task, confirmAction)) goBack();
          })}
      >
        <Icon name="trash" /> Move to trash…
      </button>
    {/if}
  </Menu>
{/snippet}

{#snippet dateFields(quick = false)}
  <div class="task-planning-fields" class:task-planning-quick={quick}>
    {#each dates as { label, icon, value, empty } (label)}
      {#if !quick || label !== 'Duration' || value}
        <button
          type="button"
          class="task-property"
          disabled={!canWrite}
          onclick={() => (showSchedule = label)}
        >
          <Icon name={icon} size={16} />
          <span class="task-property-text">
            <strong>
              {quick && label === 'Planned' && value ? 'Planned for' : label}
            </strong>
            <span>{value || empty}</span>
          </span>
          {#if !quick && canWrite}<Icon name="edit" size={13} />{/if}
        </button>
      {/if}
    {/each}
  </div>
{/snippet}

{#snippet content()}
  {#if !task && loading}
    <Loading kind="task" label="Loading task" />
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
      class:full-task={!panel}
      class:is-complete={task.complete}
      data-edit-mode={editing ? 'combined' : undefined}
      data-priority={priority ?? ''}
      data-task-page
      data-task-id={task.id}
      data-revision={task.revision}
      data-list-id={task.list_id}
      data-can-write={canWrite}
      data-complete={task.complete}
    >
      {#if !panel}
        <nav class="breadcrumbs" aria-label="Task location">
          {#if space}
            <a href={`/space/${encodeURIComponent(space.reference)}`}>
              @{space.slug || space.title}
            </a>
            <span aria-hidden="true">/</span>
          {/if}
          {#if list && task.list_id !== appState.session.inbox_id}
            <a href={`/lists/${encodeURIComponent(list.reference)}`}>
              #{list.slug || list.title}
            </a>
          {:else}
            <a href="/inbox">Inbox</a>
          {/if}
          {#each crumbs as crumb (crumb.id)}
            <span aria-hidden="true">/</span>
            <a href={taskPath(crumb.public_reference)}>
              {crumb.title || crumb.public_reference}
            </a>
          {/each}
          <span aria-hidden="true">/</span>
          <span aria-current="page" title={task.title}>
            {task.parent_id ? 'Sub-task' : 'Task'}
          </span>
        </nav>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="task-page-heading"
        oncontextmenu={(event) => menu?.showAt(event)}
        onkeydown={(event) => menu?.shortcut(event)}
      >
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
            bind:this={titleButton}
            data-edit-title
            disabled={!canWrite}
            onclick={() => openEditor()}
            oncontextmenu={(event) => {
              if (!canWrite) return;
              event.preventDefault();
              openEditor();
            }}
          >
            {task.title}
          </button>
        </h1>
        {#if !panel}
          {@render reference()}
          <button
            type="button"
            class="task-details-toggle"
            data-open-advanced
            aria-label="Task details"
            aria-expanded={Boolean(detailsTab)}
            bind:this={settingsToggle}
            onclick={() => (detailsTab ? closeDetails() : planning())}
          >
            <Icon name="panel" size={18} />
          </button>
          {@render actions()}
        {/if}
      </div>
      {#if task.complete}
        <button
          type="button"
          class="task-completion-label"
          onclick={() => (detailsTab = 'Activity')}
        >
          Completed · View activity
        </button>
      {/if}
      {#if panel && schedule && !editing}
        <div
          class="task-date-summary task-panel-dates"
          role="group"
          aria-label="Task schedule"
        >
          {@render dateFields(true)}
        </div>
      {:else if !panel}
        <button
          type="button"
          class="task-due-summary"
          data-task-due
          aria-label="Edit planning"
          disabled={!schedule}
          onclick={() => planning()}
        >
          <span class="task-priority-line">
            <span class="task-priority-summary" data-priority={priority ?? ''}>
              <Icon name={priority == null ? 'calendar' : 'flag'} size={16} />
              {priority == null
                ? 'Plan task'
                : `P${priority} · ${priorityNames[priority]}`}
            </span>
          </span>
          {#if planned}
            <span class="task-date-summary">
              <Icon name="calendar" /> Planned for {dateLabel(planned)}
            </span>
          {/if}
          {#if due}
            <span class="task-date-summary">
              <Icon name="clock" /> Due {dateLabel(due)}
            </span>
          {/if}
          {#if schedule?.duration_minutes != null}
            <span class="task-date-summary">
              <Icon name="clock" />
              {schedule.duration_minutes} min
            </span>
          {/if}
        </button>
      {/if}
      {#if tags.length}
        <ul class="task-tags" aria-label="Task tags">
          {#each tags as tag (tag.id)}<li class="inbox-tag">+{tag.name}</li>{/each}
        </ul>
      {/if}
      {#if problem && !editing && !detailsTab}<p role="alert">{problem}</p>{/if}
      {#if editing}
        <TaskEditor
          originalTitle={task.title}
          bind:literal={editLiteral}
          full
          bind:title={editTitle}
          bind:description={editDescription}
          {busy}
          focus={editFocus}
          onsubmit={saveEdit}
          oncancel={closeEditor}
          ondiscard={editTitle !== task.title ||
          editDescription !== (task.description || '')
            ? discardEdit
            : undefined}
          error={problem}
          conflict={editRevision !== task.revision}
          onresolve={() => {
            editRevision = task.revision;
            problem = '';
          }}
        />
      {:else}
        <section class="task-page-brief" aria-label="Task description">
          <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
          <div
            class="markdown"
            data-saved-description
            onclick={(event) => {
              if (canWrite && !event.target.closest('a,button,input'))
                openEditor('description');
            }}
            oncontextmenu={(event) => {
              if (!canWrite || event.target.closest('a')) return;
              event.preventDefault();
              openEditor('description');
            }}
          >
            {#if task.description_html}{@html task.description_html}{:else}{task.description}{/if}
          </div>
          {#if canWrite}
            <button
              type="button"
              class:sr-only={Boolean(task.description)}
              data-edit-description
              onclick={() => openEditor('description')}
            >
              <Icon name="edit" size={16} />{task.description
                ? 'Edit description'
                : 'Add description'}
            </button>
          {/if}
        </section>
      {/if}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Only programmatic focus at -1) -->
      <section
        class="task-page-checklist"
        id={`${uid}-subtasks`}
        tabindex={panel ? -1 : undefined}
        bind:this={checklist}
        aria-label="Sub-tasks"
        aria-busy={treeLoading}
      >
        {#if leafTasks.length || (panel && (canWrite || treeError))}
          <div class="checklist-heading">
            <h2>
              {#if panel}<Icon name="subtasks" size={17} />{/if}Sub-tasks
            </h2>
            {#if leafTasks.length}
              <div class="checklist-status">
                {#if !tree?.next_cursor}
                  <progress
                    aria-label="Sub-task completion"
                    max={leafTasks.length}
                    value={completedChildren}
                  ></progress>
                {/if}
                <span data-child-progress>
                  {completedChildren} of {leafTasks.length}
                  {tree?.next_cursor ? 'loaded items' : 'complete'}
                </span>
              </div>
            {/if}
          </div>
        {/if}
        {#if treeError}<p role="alert">
            {treeError}
            <button type="button" onclick={() => requestTree(rootPath, null)}>
              Reload sub-tasks
            </button>
          </p>{/if}
        {#if treeLoading && !tree}<Loading kind="rows" label="Loading sub-tasks" />{/if}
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
            <DeferredForm
              load={() => import('./Capture.svelte')}
              loadingLabel="Loading task editor"
              listId={task.list_id}
              parentId={task.id}
              inline
              onclose={async () => {
                addChild = false;
                await tick();
                childButton?.focus({ preventScroll: true });
              }}
            />
          {:else}
            <button
              type="button"
              class="add-action"
              data-child-composer
              bind:this={childButton}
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
            class="add-action panel-breakdown-action"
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
    </section>
    {#if showSchedule && schedule}<DeferredForm
        load={() => import('./ScheduleDialog.svelte')}
        loadingLabel="Loading schedule"
        {task}
        initial={schedule}
        field={showSchedule}
        {canWrite}
        onclose={() => {
          showSchedule = '';
        }}
      />{/if}
    {#if showMove}<DeferredForm
        load={() => import('./MoveDialog.svelte')}
        loadingLabel="Loading move options"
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
      <Export kind="task" id={task.id} onclose={() => (showExport = false)} />
    {/if}
  {/if}
{/snippet}

{#snippet tabs()}
  <div class="task-detail-tabs" role="tablist" aria-label="Task details">
    {#each detailTabs as { label, icon }, index (label)}
      <button
        type="button"
        role="tab"
        id={`${uid}-tab-${label}`}
        aria-selected={detailsTab === label}
        aria-controls={`${uid}-details`}
        tabindex={detailsTab === label ? 0 : -1}
        onclick={() => (detailsTab = label)}
        onkeydown={(event) => {
          const next = {
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
            Home: 0,
            End: detailTabs.length - 1,
          }[event.key];
          if (next == null) return;
          event.preventDefault();
          detailsTab = detailTabs[(next + detailTabs.length) % detailTabs.length].label;
          document.getElementById(`${uid}-tab-${detailsTab}`)?.focus();
        }}
      >
        <Icon name={icon} size={16} />
        {label}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet detailContent()}
  <div
    class="task-detail-content"
    id={`${uid}-details`}
    role="tabpanel"
    aria-labelledby={`${uid}-tab-${detailsTab}`}
  >
    {#if detailsTab === 'Planning' && schedule}
      <section class="task-property-group" aria-label="Schedule">
        <h3>Schedule</h3>
        {@render dateFields()}
      </section>
      <fieldset class="task-priority-options">
        <legend>Priority</legend>
        <div class="task-priority-buttons">
          {#each priorityNames as name, index (name)}
            <button
              type="button"
              aria-label={`P${index} · ${name}`}
              aria-pressed={priority === index}
              title={name}
              data-priority={index}
              disabled={!canWrite || busy}
              onclick={() => setPriority(index)}
            >
              <Icon name="flag" size={16} /> P{index}
            </button>
          {/each}
        </div>
        <div class="task-priority-caption">
          <span>{priority == null ? 'No priority set' : priorityNames[priority]}</span>
          {#if canWrite && priority != null}
            <button type="button" disabled={busy} onclick={() => setPriority(null)}>
              Clear priority
            </button>
          {/if}
        </div>
      </fieldset>
      <section class="task-property-group" aria-label="Reminders and repeat">
        <h3>{canWrite && !task.parent_id ? 'Reminders and repeat' : 'Reminders'}</h3>
        <button
          type="button"
          class="task-property task-planning-group"
          disabled={!canWrite && !timing?.reminders?.length}
          onclick={() => (showSchedule = 'Reminders')}
        >
          <Icon name="bell" size={16} />
          <strong>Reminders</strong>
          <span>
            {timing?.reminders?.length ? `${timing.reminders.length} set` : 'None'}
          </span>
        </button>
        {#if canWrite && !task.parent_id}
          <button
            type="button"
            class="task-property task-planning-group"
            onclick={() => (showSchedule = 'Repeat')}
          >
            <Icon name="repeat" size={16} /> <strong>Repeat this task</strong>
            <Icon name="plus" size={14} />
          </button>
        {/if}
      </section>
    {:else if detailsTab === 'Tags'}
      {#if tags.length}
        <ul class="task-tags" aria-label="Task tags">
          {#each tags as tag (tag.id)}<li class="inbox-tag">+{tag.name}</li>{/each}
        </ul>
      {:else if !showTags}
        <EmptyState icon="link" title="No tags" />
      {/if}
      {#if canWrite && !showTags}
        <button type="button" class="add-action" onclick={openTags}>
          <Icon name="edit" size={16} /> Edit tags
        </button>
      {/if}
      {#if showTags}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
        <form onkeydown={formKeys} class="entry-form" onsubmit={saveTags}>
          <label>Tags, separated by commas<input bind:value={tagDraft} /></label>
          <FormActions
            {busy}
            oncancel={() => (showTags = false)}
            submitLabel="Save tags"
          />
        </form>
      {/if}
    {:else if detailsTab === 'Activity'}
      <section
        class="task-activity"
        aria-label="Task activity"
        aria-busy={activityLoading}
      >
        {#if activityLoading && !activity.length}<Loading label="Loading activity" />{/if}
        {#if !activityLoading && !activityError && !activity.length}
          <EmptyState icon="clock" title="No activity yet" />
        {/if}
        {#if activityError}<p role="alert">{activityError}</p>{/if}
        <ol>
          {#each activity as item (item.sequence)}
            <li>
              <span>
                {item.actions?.map((action) => action.replaceAll('_', ' ')).join(', ') ||
                  item.kind} · {item.title}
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
    {#if problem}<p role="alert">{problem}</p>{/if}
  </div>
{/snippet}

{#if panel}
  <TaskPanel {loading} onclose={closeTask}>
    {#snippet header()}
      {#if task}
        {@render reference()}
        {#if !parent && children.length}{@render subtasksShortcut()}{/if}
        <div class="panel-heading-tools">
          {#if schedule}
            <Menu
              class="panel-priority-picker"
              triggerClass="task-priority-toggle"
              label="Change priority"
              data-priority={priority ?? ''}
            >
              {#snippet trigger()}
                <Icon name="flag" size={15} />
                {priority == null ? 'Priority' : `P${priority}`}
              {/snippet}
              {#each priorityNames as name, index (name)}
                <button
                  type="button"
                  disabled={!canWrite || busy}
                  aria-pressed={priority === index}
                  data-priority={index}
                  onclick={() => setPriority(index)}
                >
                  <Icon name="flag" /> P{index} · {name}
                </button>
              {/each}
              {#if canWrite && priority != null}
                <button type="button" disabled={busy} onclick={() => setPriority(null)}>
                  <Icon name="minus" /> Clear priority
                </button>
              {/if}
              <button type="button" onclick={() => planning()}>
                <Icon name="calendar" /> Edit planning…
              </button>
            </Menu>
          {/if}
          <a
            href={taskHref(task)}
            class="planning-detail-open-page"
            aria-label="Open full task"
            title="Open full task"
          >
            <Icon name="open" size={18} />
          </a>
          {@render actions()}
        </div>
      {/if}
    {/snippet}
    {#snippet navigation()}
      {#if task && parent}
        <nav class="task-panel-navigation" aria-label="Task hierarchy">
          <a href={taskHref(parent)} onclick={openParent} title={parent.title}>
            <Icon name="back" size={15} />
            <span>Parent</span>
            <strong>{parent.title || parent.public_reference}</strong>
          </a>
          {#if children.length}{@render subtasksShortcut()}{/if}
        </nav>
      {/if}
    {/snippet}
    {@render content()}
    {#if task && detailsTab}
      <Dialog title="Task details" onclose={closeDetails}>
        {@render tabs()}
        {@render detailContent()}
      </Dialog>
    {/if}
  </TaskPanel>
{:else}
  {@render content()}
  {#if task && detailsTab}
    <TaskPanel docked onclose={closeDetails}>
      {#snippet header()}
        <div class="task-dock-heading">
          <strong>Task details</strong>
          <span title={task.title}>{task.title}</span>
        </div>
      {/snippet}
      {#snippet navigation()}{@render tabs()}{/snippet}
      {@render detailContent()}
    </TaskPanel>
  {/if}
{/if}
