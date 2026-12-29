<script>
  import { formKeys } from '../forms.js';
  import FormActions from '../FormActions.svelte';
  import DeferredForm from '../DeferredForm.svelte';
  import { onDestroy, tick } from 'svelte';
  import { api } from '../api.js';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Menu from '../Menu.svelte';
  import { listColor } from '../organization/appearance.js';
  import {
    closeTask,
    openTask,
    navigate,
    refresh,
    appState,
    toast,
  } from '../state.svelte.js';
  import Discussion from './Discussion.svelte';
  import CompletionButton from './CompletionButton.svelte';
  import { completionMotion } from './completion-motion.js';
  import TaskPanel from './TaskPanel.svelte';
  import TaskRow from './TaskRow.svelte';
  import { ambiguousCaptures, captureRowKey, captureRows } from './capture-rows.js';
  import { releaseCapturePayloads, trackCaptureView } from './capture-queue.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { prepareSound, playCompletion } from './completion-sound.js';
  import { recurrenceCadence, recurrenceDates, recurrenceStates } from './recurrence.js';
  import {
    archiveTask,
    changeCompletion,
    scheduleLabel,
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
  let recurrence = $state(null);
  let tags = $state([]);
  let sectionId = $state(null);
  let loading = $state(true);
  let treeLoading = $state(true);
  let error = $state('');
  let treeError = $state('');
  let problem = $state('');
  let busy = $state(false);
  let editing = $state('');
  let editTitle = $state('');
  let editDescription = $state('');
  let editRevision = $state(null);
  let editLiteral = $state(false);
  let titleButton = $state();
  let descriptionButton = $state();
  let addChild = $state(false);
  let childButton = $state();
  let checklist = $state();
  let showSchedule = $state('');
  let detailsTab = $state('');
  let activityLoading = $state(false);
  let settingsToggle = $state();
  const detailTabs = [
    { label: 'Planning', icon: 'calendar' },
    { label: 'Tags', icon: 'plus-circle' },
    { label: 'Activity', icon: 'clock' },
  ];
  const activityLabels = {
    create: 'Task created',
    completed: 'Task completed',
    reopened: 'Task reopened',
    title_changed: 'Title changed',
    description_changed: 'Description edited',
    parent_changed: 'Parent task changed',
    moved: 'Task moved',
    move: 'Task moved',
    move_out: 'Task moved out of list',
    planned_changed: 'Planned date changed',
    due_changed: 'Due date changed',
    priority_changed: 'Priority changed',
    reminders_changed: 'Reminders changed',
    schedule: 'Schedule updated',
    tags: 'Tags updated',
    section: 'Section changed',
    reorder: 'Task reordered',
    trash: 'Task moved to Trash',
    restore: 'Task restored',
    update: 'Task updated',
    undo: 'Change undone',
  };
  const activityIcons = {
    create: 'plus',
    completed: 'check',
    reopened: 'arrow-uturn-left',
    moved: 'move',
    move: 'move',
    schedule: 'calendar',
    tags: 'plus-circle',
    trash: 'trash',
    restore: 'archive-box',
    undo: 'arrow-uturn-left',
  };
  const activityDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  let showMove = $state('');
  let showTags = $state(false);
  let tagInput = $state();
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
  let pendingChildren = $derived(
    task
      ? captureRows(
          { listId: task.list_id, parentId: task.id, ambiguous: tree?.ambiguous },
          children,
          tree?.loadedRevision ?? 0,
        )
      : [],
  );
  let byParent = $derived(Map.groupBy(children, (child) => child.parent_id));
  let directChildren = $derived([...(byParent.get(task?.id) || []), ...pendingChildren]);
  onDestroy(
    trackCaptureView(({ payload }) =>
      payload.tasks[0].parent_id === task?.id ? (tree?.loadedRevision ?? 0) : Infinity,
    ),
  );
  let leafTasks = $derived(children.filter((child) => !byParent.has(child.id)));
  let completedChildren = $derived(leafTasks.filter(({ complete }) => complete).length);
  let timing = $derived(schedule?.schedule);
  let canStartRecurrence = $derived(
    canWrite && !task?.parent_id && !task?.complete && !recurrence,
  );
  let priority = $derived(timing ? timing.priority : task?.priority);
  let planned = $derived(timing?.planned);
  let due = $derived(timing?.due);
  let dates = $derived([
    {
      label: 'Planned',
      icon: 'calendar',
      value: planned && scheduleLabel(planned),
      empty: 'Set planned date',
    },
    {
      label: 'Due',
      icon: 'flag',
      value: due && scheduleLabel(due),
      empty: 'Set due date',
    },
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
      originalTask = tree = schedule = recurrence = null;
      tags = [];
      sectionId = null;
      editing = '';
      addChild = showTags = showExport = false;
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
        recurrence = value.recurrence;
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
    const value = editing === 'title' ? editTitle : editDescription;
    writeDraft(
      editing,
      value === (task[editing] ?? '')
        ? null
        : {
            value,
            revision: editRevision,
            literal: editLiteral,
          },
    );
  });

  function readDrafts() {
    const saved = JSON.parse(localStorage.getItem(prefix)) || {};
    // Older versions saved both fields in a single draft.
    if (typeof saved.title === 'string') {
      const { title, description, revision, literal } = saved;
      return {
        ...(title !== task.title && { title: { value: title, revision, literal } }),
        ...(description !== task.description && {
          description: { value: description, revision },
        }),
      };
    }
    return saved;
  }

  function writeDraft(field, draft, updated) {
    try {
      const drafts = readDrafts();
      if (draft) drafts[field] = draft;
      else delete drafts[field];
      const other = drafts[field === 'title' ? 'description' : 'title'];
      if (updated && other?.revision === editRevision) other.revision = updated.revision;
      if (Object.keys(drafts).length)
        localStorage.setItem(prefix, JSON.stringify(drafts));
      else localStorage.removeItem(prefix);
    } catch {
      /* Storage may be disabled. */
    }
  }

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
    const loadedRevision = appState.revision;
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
      tree = cursor
        ? {
            ...value,
            items: [...tree.items, ...value.items],
            loadedRevision: tree.loadedRevision,
            ambiguous: tree.ambiguous,
          }
        : {
            ...value,
            loadedRevision,
            ambiguous: tree ? tree.ambiguous : ambiguousCaptures(value.items),
          };
      releaseCapturePayloads();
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
    if (busy) return;
    let saved;
    try {
      saved = readDrafts()[field];
    } catch {
      /* Storage may be disabled. */
    }
    editLiteral = saved?.literal ?? false;
    editTitle = field === 'title' ? (saved?.value ?? task.title) : task.title;
    editDescription =
      (field === 'description' ? (saved?.value ?? task.description) : task.description) ??
      '';
    editRevision = saved?.revision ?? task.revision;
    editing = field;
    problem = '';
  }

  async function closeEditor() {
    const field = editing;
    editing = '';
    problem = '';
    await tick();
    (field === 'description' ? descriptionButton : titleButton)?.focus({
      preventScroll: true,
    });
  }

  function discardEdit(field, updated) {
    writeDraft(field, null, updated);
    closeEditor();
  }

  function saveEdit(event) {
    event.preventDefault();
    const field = editing;
    const value = field === 'title' ? editTitle : editDescription;
    run(async () => {
      const { structuredEdit } = await import('./structured-edit.js');
      const updated = await structuredEdit(
        task,
        { revision: editRevision, [field]: value },
        appState.session?.prefs?.timezone,
        editLiteral,
      );
      discardEdit(field, updated);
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

  async function openTags() {
    tagDraft = tags.map(({ name }) => name).join(', ');
    tagRevision = task.revision;
    showTags = true;
    await tick();
    tagInput?.focus();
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

  async function closeDetails() {
    detailsTab = '';
    await tick();
    settingsToggle?.focus({ preventScroll: true });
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
      if (editing) {
        if (!busy) closeEditor();
      } else if (detailsTab) closeDetails();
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
    {#each items as child (captureRowKey(child, tree?.ambiguous))}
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
    <span>{taskReference(task)}</span>
    <Icon name="copy" size={13} />
  </button>
{/snippet}

{#snippet detailsToggle()}
  <button
    type="button"
    class={panel ? 'task-schedule-details' : 'task-details-toggle'}
    data-open-advanced
    aria-label={panel ? 'Open task details' : 'Task details'}
    aria-expanded={Boolean(detailsTab)}
    aria-haspopup={panel ? 'dialog' : undefined}
    bind:this={settingsToggle}
    onclick={() => (detailsTab ? closeDetails() : (detailsTab = 'Planning'))}
  >
    {#if panel}
      Task details <span aria-hidden="true">›</span>
    {:else}
      <Icon name="adjustments" size={17} /> <span>Details</span>
    {/if}
  </button>
{/snippet}

{#snippet taskHeading()}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="task-page-heading"
    use:completionMotion={task}
    oncontextmenu={(event) => menu?.showAt(event)}
    onkeydown={(event) => menu?.shortcut(event)}
  >
    <CompletionButton
      class="task-page-complete"
      data-root-complete
      complete={task.complete}
      aria-label={task.complete ? 'Reopen task' : 'Complete task'}
      disabled={!canWrite || busy}
      onclick={() => changeRootCompletion(!task.complete)}
    />
    {#if editing === 'title'}
      <div class="task-title-editor">
        <h1 class="sr-only">{task.title}</h1>
        {@render editor()}
      </div>
    {:else}
      <h1>
        <button
          type="button"
          class="task-title-display"
          bind:this={titleButton}
          data-edit-title
          data-completion-title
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
    {/if}
  </div>
{/snippet}

{#snippet completionStatus()}
  <button
    type="button"
    class="task-completion-label"
    aria-label="Completed · View activity"
    onclick={() => (detailsTab = 'Activity')}
  >
    <Icon name="check" size={15} /> Completed
  </button>
{/snippet}

{#snippet priorityPicker()}
  <Menu
    class="panel-priority-picker"
    triggerClass="task-priority-toggle"
    label="Change priority"
    data-priority={priority ?? ''}
  >
    {#snippet trigger()}
      <Icon name="flag" size={15} />
      {priority == null ? 'Priority' : `P${priority} · ${priorityNames[priority]}`}
      <Icon name="chevron-down" size={12} />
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
    {#if !tree?.next_cursor}
      <span class="task-subtask-total">{completedChildren}/{leafTasks.length}</span>
    {/if}
  </button>
{/snippet}

{#snippet actions()}
  <Menu
    class="task-actions task-context-menu"
    triggerClass="task-menu"
    label="Task actions"
    bind:this={menu}
  >
    {#if panel}
      <a href={taskHref(task)}><Icon name="open" /> Open full task</a>
    {/if}
    {#if canWrite}
      <button type="button" onclick={() => openEditor()}>
        <Icon name="edit" /> Rename task…
      </button>
      <button type="button" onclick={() => openEditor('description')}>
        <Icon name="list" />
        {task.description ? 'Edit description…' : 'Add description…'}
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
  <div
    class="task-planning-fields"
    class:task-planning-quick={quick}
    class:task-planning-timed={quick &&
      (planned?.kind === 'timed' || due?.kind === 'timed')}
  >
    {#each dates as { label, icon, value, empty } (label)}
      <button
        type="button"
        class="task-property"
        data-has-value={Boolean(value)}
        disabled={!canWrite}
        onclick={() => (showSchedule = label)}
      >
        <span class="task-property-icon">
          <Icon name={icon} size={16} />
        </span>
        <span class="task-property-text">
          <strong>{quick && label === 'Planned' && value ? 'Planned for' : label}</strong>
          <span>{value || (quick && label !== 'Duration' ? 'Set date' : empty)}</span>
        </span>
        {#if !quick && canWrite}<Icon name="edit" size={14} />{/if}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet editor()}
  {#await import('./TaskEditor.svelte')}
    <Loading kind="form" label="Loading task editor" />
  {:then editor}
    <editor.default
      originalTitle={task.title}
      bind:literal={editLiteral}
      full
      bind:title={editTitle}
      bind:description={editDescription}
      {busy}
      field={editing}
      onsubmit={saveEdit}
      oncancel={closeEditor}
      ondiscard={(
        editing === 'title'
          ? editTitle !== task.title
          : editDescription !== (task.description || '')
      )
        ? () => discardEdit(editing)
        : undefined}
      error={problem}
      conflict={editRevision !== task.revision}
      onresolve={() => {
        editRevision = task.revision;
        problem = '';
      }}
    />
  {:catch}
    <p role="alert">Could not load the task editor.</p>
    <button type="button" class="task-section-action" onclick={closeEditor}>
      Close editor
    </button>
  {/await}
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
      class="task-page task-workspace"
      class:full-task={!panel}
      class:is-complete={task.complete}
      data-edit-mode={editing || undefined}
      data-priority={priority ?? ''}
      style:--task-location-tone={list ? listColor(list.color) : undefined}
      data-task-page
      data-task-id={task.id}
      data-revision={task.revision}
      data-list-id={task.list_id}
      data-can-write={canWrite}
      data-complete={task.complete}
    >
      {#if !panel}
        <div class="task-topline">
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
          <div class="task-hero-toolbar">
            {@render reference()}
            {@render detailsToggle()}
            {@render actions()}
          </div>
        </div>
      {/if}
      <header class="task-hero">
        {#if panel}
          <nav class="task-panel-navigation" aria-label="Task hierarchy">
            {#if parent}
              <a href={taskHref(parent)} onclick={openParent} title={parent.title}>
                <Icon name="back" size={15} />
                <span>Parent</span>
                <strong>{parent.title || parent.public_reference}</strong>
              </a>
            {:else if list && task.list_id !== appState.session.inbox_id}
              <a href={`/lists/${encodeURIComponent(list.reference)}`}>
                <Icon name="list" size={15} />
                <strong>#{list.slug || list.title}</strong>
              </a>
            {:else}
              <a href="/inbox">
                <Icon name="inbox" size={15} /> <strong>Inbox</strong>
              </a>
            {/if}
          </nav>
        {/if}
        {@render taskHeading()}
        {#if schedule || leafTasks.length || task.complete || tags.length}
          <div class="task-hero-meta">
            {#if task.complete}{@render completionStatus()}{/if}
            {#if schedule}{@render priorityPicker()}{/if}
            {#if leafTasks.length}{@render subtasksShortcut()}{/if}
            {#if tags.length}
              <ul class="task-hero-tags" aria-label="Task tags">
                {#each tags as tag (tag.id)}
                  <li>
                    <button
                      type="button"
                      class="inbox-tag"
                      onclick={() => (detailsTab = 'Tags')}
                    >
                      +{tag.name}
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/if}
      </header>
      {#if schedule}
        <section
          class="task-schedule-summary task-date-summary"
          aria-label="Task schedule"
        >
          <div class="task-section-heading">
            <h2>Schedule</h2>
            {#if canStartRecurrence}
              <button
                type="button"
                class="task-section-action"
                onclick={() => (showSchedule = 'Repeat')}
              >
                <Icon name="repeat" size={16} /> Repeat
              </button>
            {/if}
            {#if panel}{@render detailsToggle()}{/if}
          </div>
          {@render dateFields(true)}
          {#if recurrence}{@render recurrenceStatus()}{/if}
        </section>
      {/if}
      {#if problem && !editing && !detailsTab}<p role="alert">{problem}</p>{/if}
      {#if task.description || canWrite}
        <section class="task-page-brief" aria-label="Task description">
          {#if editing === 'description'}
            <div class="task-section-heading"><h2>Description</h2></div>
            {@render editor()}
          {:else}
            {#if task.description}
              <div class="task-section-heading">
                <h2><Icon name="list" size={17} /> Description</h2>
                {#if canWrite}
                  <button
                    type="button"
                    class="task-section-action"
                    data-edit-description
                    bind:this={descriptionButton}
                    onclick={() => openEditor('description')}
                  >
                    <Icon name="edit" size={16} /> <span>Edit</span><span class="sr-only">
                      description
                    </span>
                  </button>
                {/if}
              </div>
            {/if}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (The adjacent Edit description button supports keyboard editing without nesting Markdown links inside a button.) -->
            <div
              class="markdown"
              data-saved-description
              hidden={!task.description}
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
            {#if canWrite && !task.description}
              <button
                type="button"
                class="task-add-description"
                data-edit-description
                bind:this={descriptionButton}
                onclick={() => openEditor('description')}
              >
                <Icon name="edit" size={17} /> Add description
              </button>
            {/if}
          {/if}
        </section>
      {/if}
      {#if canWrite || children.length || treeLoading || treeError}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Only programmatic focus at -1) -->
        <section
          class="task-page-checklist"
          id={`${uid}-subtasks`}
          tabindex={-1}
          bind:this={checklist}
          aria-label="Sub-tasks"
          aria-busy={treeLoading}
        >
          {#if children.length || pendingChildren.length || addChild || treeError}
            <div class="task-section-heading checklist-heading">
              <h2>
                <Icon name="subtasks" size={17} /> Sub-tasks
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
          {#if directChildren.length}{@render childRows(directChildren)}{/if}
          {#if tree?.next_cursor}<button
              type="button"
              class="min-h-11"
              disabled={treeLoading}
              onclick={() => requestTree(rootPath, tree.next_cursor)}
            >
              Load more sub-tasks
            </button>{/if}
          {#if canWrite && addChild}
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
          {/if}
          {#if canWrite && (!addChild || assist)}
            <div class="task-checklist-actions">
              {#if !addChild}
                <button
                  type="button"
                  class="task-section-action"
                  data-child-composer
                  bind:this={childButton}
                  onclick={() => {
                    addChild = true;
                  }}
                >
                  <Icon name="plus" size={17} /> Add sub-task
                </button>
              {/if}
              {#if assist}
                <button
                  type="button"
                  class="task-section-action panel-breakdown-action"
                  onclick={() => {
                    showBreakdown = true;
                  }}
                >
                  <Icon name="sparkles" size={17} /> AI breakdown…
                </button>
              {/if}
            </div>
          {/if}
        </section>
      {/if}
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
      <DeferredForm
        load={() => import('../organization/Export.svelte')}
        loadingLabel="Loading export"
        kind="task"
        id={task.id}
        onclose={() => (showExport = false)}
      />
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

{#snippet recurrenceStatus()}
  <div class="task-property task-property-wide">
    <span class="task-property-icon"><Icon name="repeat" size={16} /></span>
    <span class="task-property-text">
      <strong>
        Recurring · {recurrenceStates[recurrence.state] ?? 'Past occurrence'}
      </strong>
      <span>
        {recurrenceCadence(recurrence.rule)} · {recurrenceDates[recurrence.schedule_on]}
      </span>
    </span>
  </div>
{/snippet}

{#snippet detailContent()}
  {#key detailsTab}
    <div
      class="task-detail-content"
      id={`${uid}-details`}
      role="tabpanel"
      aria-labelledby={`${uid}-tab-${detailsTab}`}
    >
      {#if detailsTab === 'Planning' && schedule}
        <section class="task-inspector-section" aria-label="Schedule">
          <div class="task-section-heading">
            <h3><Icon name="calendar" size={18} /> Schedule</h3>
          </div>
          {@render dateFields()}
        </section>
        <section class="task-inspector-section" aria-label="Priority">
          <div class="task-section-heading">
            <h3><Icon name="flag" size={18} /> Priority</h3>
            {#if canWrite && priority != null}
              <button
                type="button"
                class="task-section-action"
                disabled={busy}
                onclick={() => setPriority(null)}
              >
                Clear priority
              </button>
            {:else}
              <span class="task-inspector-caption">
                {priority == null ? 'No priority set' : priorityNames[priority]}
              </span>
            {/if}
          </div>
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
                <span><Icon name="flag" size={16} /> P{index}</span>
                <small>{name}</small>
              </button>
            {/each}
          </div>
        </section>
        <section
          class="task-inspector-section"
          aria-label={recurrence || canStartRecurrence
            ? 'Reminders and repeat'
            : 'Reminders'}
        >
          <div class="task-section-heading">
            <h3>
              <Icon name="bell" size={18} /> Reminders{recurrence || canStartRecurrence
                ? ' & repeat'
                : ''}
            </h3>
          </div>
          <button
            type="button"
            class="task-property task-property-wide"
            disabled={!canWrite && !timing?.reminders?.length}
            onclick={() => (showSchedule = 'Reminders')}
          >
            <span class="task-property-icon"><Icon name="bell" size={16} /></span>
            <span class="task-property-text">
              <strong>Reminders</strong>
              <span>
                {timing?.reminders?.length
                  ? `${timing.reminders.length} set`
                  : 'None set'}
              </span>
            </span>
            {#if canWrite}<Icon name="edit" size={14} />{/if}
          </button>
          {#if recurrence}
            {@render recurrenceStatus()}
          {:else if canStartRecurrence}
            <button
              type="button"
              class="task-property task-property-wide"
              onclick={() => (showSchedule = 'Repeat')}
            >
              <span class="task-property-icon"><Icon name="repeat" size={16} /></span>
              <span class="task-property-text"><strong>Repeat this task</strong></span>
              <Icon name="edit" size={14} />
            </button>
          {/if}
        </section>
      {:else if detailsTab === 'Planning'}
        <Loading label="Loading schedule" />
      {:else if detailsTab === 'Tags'}
        <section class="task-inspector-section task-tags-section" aria-label="Task tags">
          {#if showTags || tags.length}
            <div class="task-section-heading">
              <h3><Icon name="plus-circle" size={18} /> Tags</h3>
              {#if canWrite && !showTags}
                <button type="button" class="task-section-action" onclick={openTags}>
                  <Icon name="edit" size={16} /> Edit tags
                </button>
              {/if}
            </div>
            {#if showTags}
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
              <form
                onkeydown={formKeys}
                class="entry-form task-tag-editor"
                onsubmit={saveTags}
              >
                <label>
                  Tags, separated by commas
                  <input
                    bind:this={tagInput}
                    bind:value={tagDraft}
                    placeholder="e.g. errands, weekend"
                  />
                </label>
                <FormActions
                  {busy}
                  oncancel={() => (showTags = false)}
                  submitLabel="Save tags"
                />
              </form>
            {:else}
              <ul class="task-tags" aria-label="Assigned tags">
                {#each tags as tag (tag.id)}
                  <li class="inbox-tag"><span aria-hidden="true">+</span>{tag.name}</li>
                {/each}
              </ul>
            {/if}
          {:else}
            <div class="task-detail-empty">
              <span class="task-empty-icon"><Icon name="plus-circle" size={24} /></span>
              <h3>No tags</h3>
              {#if canWrite}
                <p>Use tags to group tasks you want to find together.</p>
                <button type="button" class="task-inspector-action" onclick={openTags}>
                  <Icon name="plus" size={16} /> Add tags
                </button>
              {/if}
            </div>
          {/if}
        </section>
      {:else if detailsTab === 'Activity'}
        <section
          class="task-inspector-section task-activity"
          aria-label="Task activity"
          aria-busy={activityLoading}
        >
          {#if activityLoading && !activity.length}<Loading
              label="Loading activity"
            />{/if}
          {#if !activityLoading && !activityError && !activity.length}
            <div class="task-detail-empty">
              <span class="task-empty-icon"><Icon name="clock" size={24} /></span>
              <h3>No activity yet</h3>
            </div>
          {/if}
          {#if activityError}
            <p role="alert">{activityError}</p>
            <button
              type="button"
              class="task-section-action"
              onclick={() => loadActivity()}
            >
              <Icon name="repeat" size={16} /> Reload activity
            </button>
          {/if}
          {#if activity.length}
            <ol class="task-timeline">
              {#each activity as item (item.sequence)}
                {@const actions = item.actions?.length ? item.actions : [item.kind]}
                {@const action = actions[0]}
                {@const time = item.occurred_at && new Date(item.occurred_at * 1000)}
                <li data-activity-action={action}>
                  <span class="task-timeline-marker">
                    <Icon name={activityIcons[action] || 'edit'} size={15} />
                  </span>
                  <div class="task-timeline-copy">
                    <strong>
                      {actions
                        .map(
                          (entry) => activityLabels[entry] || entry.replaceAll('_', ' '),
                        )
                        .join(' · ')}
                    </strong>
                    {#if item.title !== task.title}<span>{item.title}</span>{/if}
                    {#if item.actor || time}
                      <span class="task-timeline-meta">
                        {#if item.actor}<span>{item.actor}</span>{/if}
                        {#if time}<time datetime={time.toISOString()}>
                            {activityDate.format(time)}
                          </time>{/if}
                      </span>
                    {/if}
                  </div>
                  {#if canWrite && item.undo_revision}
                    <button
                      type="button"
                      class="task-section-action"
                      onclick={() => undoActivity(item)}
                      disabled={busy}
                    >
                      <Icon name="arrow-uturn-left" size={15} /> Undo
                    </button>
                  {/if}
                </li>
              {/each}
            </ol>
          {/if}
          {#if activityCursor}
            <button
              type="button"
              class="task-section-action task-load-activity"
              onclick={() => loadActivity(activityCursor)}
              disabled={activityLoading}
            >
              <Icon name="chevron-down" size={15} />
              {activityLoading ? 'Loading activity…' : 'Load more activity'}
            </button>
          {/if}
        </section>
      {/if}
      {#if problem}<p role="alert">{problem}</p>{/if}
    </div>
  {/key}
{/snippet}

{#if panel}
  <TaskPanel {loading} onclose={closeTask}>
    {#snippet header()}
      {#if task}
        {@render reference()}
        {@render actions()}
      {/if}
    {/snippet}
    {@render content()}
    {#if task && detailsTab}
      <Dialog title="Task details" variant="task-inspector-dialog" onclose={closeDetails}>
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
          <span class="task-dock-icon"><Icon name="adjustments" size={19} /></span>
          <div>
            <strong>Task details</strong>
            <span title={task.title}>{task.title}</span>
          </div>
        </div>
      {/snippet}
      {#snippet navigation()}{@render tabs()}{/snippet}
      {@render detailContent()}
    </TaskPanel>
  {/if}
{/if}
