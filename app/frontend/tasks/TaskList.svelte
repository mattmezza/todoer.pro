<script>
  import DeferredForm from '../DeferredForm.svelte';
  import EmptyState from '../EmptyState.svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Menu from '../Menu.svelte';
  import { navigate, refresh, appState, toast } from '../state.svelte.js';
  import TaskRow from './TaskRow.svelte';
  import { ambiguousCaptures, captureRowKey, captureRows } from './capture-rows.js';
  import { releaseCapturePayloads, trackCaptureView } from './capture-queue.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { applyBulk, completionNotice, taskPath } from './task-actions.js';
  import { prepareSound } from './completion-sound.js';
  import { completionEnter, completionExit } from './completion-motion.js';

  let {
    listId,
    listSlug,
    canWrite = true,
    showCompleted = false,
    layout = 'list',
    onfilter,
  } = $props();
  let board = $state.raw(null);
  let previouslyCompleted = $state.raw(new Set());
  let loading = $state(true);
  let error = $state('');
  let actionError = $state('');
  let busy = $state(false);
  let captureSection = $state(null);
  let collapsed = $state({});
  let expanded = $state({});
  let editing = $state(null);
  let addSectionButton = $state();
  let sectionTitle = $state('');
  let sectionDescription = $state('');
  let sectionError = $state('');
  let move = $state(null);
  let archived = $state(null);
  let checklistPicker = $state(null);
  let sectionMenus = {};
  let archiveError = $state('');
  let dragTask = $state(null);
  let dropTask = $state(null);
  let dropColumn = $state(null);
  let dragSection = $state('');
  let sectionDrop = $state.raw(null);
  let taskBoard;
  let sectionContainer = $state();
  let fadeLeft = $state(false);
  let fadeRight = $state(false);
  let sectionPointer;
  let sectionScrollFrame = 0;
  let touchDrag;
  let columnScrollFrame = 0;
  let columns = $derived(layout === 'columns');
  let path = $derived(`/lists/${encodeURIComponent(listId)}`);
  let sections = $derived(board?.sections || []);
  let tasks = $derived(board?.tasks || []);
  let pending = $derived(
    captureRows(
      { listId, ambiguous: board?.ambiguous },
      tasks,
      board?.loadedRevision ?? 0,
    ),
  );
  let pendingRoots = $derived(
    Map.groupBy(
      pending.filter((task) => !task.parent_id),
      (task) => task.section_id || '',
    ),
  );
  let pendingChildren = $derived(Map.groupBy(pending, (task) => task.parent_id));
  let completedCount = $derived(tasks.filter((task) => task.complete).length);
  let siblings = $derived(Map.groupBy(tasks, (task) => task.parent_id || ''));
  let groups = $derived(
    Map.groupBy(siblings.get('') || [], (task) => task.section_id || ''),
  );
  let stats = $derived(sectionStats());
  let closedSections = $derived(appState.session?.prefs?.collapsed_sections || []);

  onDestroy(
    trackCaptureView(({ payload }) =>
      payload.list_id === listId ? (board?.loadedRevision ?? 0) : Infinity,
    ),
  );

  $effect(() => {
    const current = path;
    const loadedRevision = appState.revision;
    const controller = new AbortController();
    if (untrack(() => board?.list_id && board.list_id !== listId)) board = null;
    loading = true;
    error = '';
    api(`${current}/board`, 'GET', undefined, {}, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        previouslyCompleted = new Set(
          (board?.list_id === listId ? board.tasks : [])
            .filter((task) => task.complete)
            .map((task) => task.id),
        );
        const ambiguous = board ? board.ambiguous : ambiguousCaptures(result.tasks);
        board = { ...result, list_id: listId, loadedRevision, ambiguous };
        releaseCapturePayloads();
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    return () => controller.abort();
  });

  $effect(() => {
    if (!columns || !sectionContainer) return;
    // Column additions and removals can change scroll width without resizing the viewport.
    sections.length;
    const viewport = sectionContainer;
    const update = () => {
      const overflow = viewport.scrollWidth - viewport.clientWidth;
      fadeLeft = overflow > 1 && viewport.scrollLeft > 1;
      fadeRight = overflow > 1 && overflow - viewport.scrollLeft > 1;
    };
    const resize = new ResizeObserver(update);
    resize.observe(viewport);
    viewport.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      resize.disconnect();
      viewport.removeEventListener('scroll', update);
    };
  });

  let focusedSection = '';
  $effect(() => {
    const reference = appState.url.searchParams.get('section');
    const section = sections.find(
      ({ id, reference: publicId }) => id === reference || publicId === reference,
    );
    if (!section) {
      focusedSection = '';
      return;
    }
    if (section.reference && reference !== section.reference) {
      const url = new URL(location.href);
      url.searchParams.set('section', section.reference);
      navigate(url, true);
    }
    if (focusedSection === section.id) return;
    focusedSection = section.id;
    collapsed[section.id] = false;
    const block = untrack(() => columns) ? 'nearest' : 'start';
    tick().then(() =>
      document
        .getElementById('section-' + section.id)
        ?.scrollIntoView({ block, inline: 'nearest' }),
    );
  });

  function sectionLink(section) {
    const url = new URL(appState.url);
    url.searchParams.set('section', section.reference || section.id);
    return url.pathname + url.search;
  }

  export function openChecklists(section = null) {
    checklistPicker = { section };
  }

  function revealChecklist(sectionId) {
    if (sectionId) {
      // The board refresh may still be loading a newly created section.
      focusedSection = '';
      navigate(sectionLink({ id: sectionId }), true);
    } else if (columns && sectionContainer) sectionContainer.scrollLeft = 0;
  }

  async function copySectionReference(section) {
    try {
      await navigator.clipboard.writeText('$' + (section.reference || section.id));
      toast('Section reference copied.');
    } catch (failure) {
      actionError = failure.message;
    }
  }

  function sectionStats() {
    const progress = new Map();
    for (const task of tasks) {
      if (siblings.has(task.id)) continue;
      const key = task.section_id || '';
      const count = progress.get(key) || { total: 0, complete: 0 };
      count.total++;
      if (task.complete) count.complete++;
      progress.set(key, count);
    }
    return progress;
  }

  function percent(count) {
    return count?.total ? Math.floor((100 * count.complete) / count.total) : 0;
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    actionError = '';
    try {
      return await action();
    } catch (failure) {
      actionError = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  async function toggle(section) {
    const previous = collapsed[section.id] ?? closedSections.includes(section.id);
    collapsed[section.id] = !previous;
    try {
      await api(`/section-preferences/${encodeURIComponent(section.id)}`, 'PUT', {
        collapsed: !previous,
      });
    } catch (failure) {
      collapsed[section.id] = previous;
      actionError = failure.message;
    }
  }

  function editSection(section) {
    if (
      !columns &&
      section &&
      (collapsed[section.id] ?? closedSections.includes(section.id))
    )
      collapsed[section.id] = false;
    editing = section || {};
    sectionTitle = section?.title || '';
    sectionDescription = section?.description || '';
    sectionError = '';
  }

  async function closeSectionEditor() {
    const section = editing?.id;
    editing = null;
    await tick();
    if (section) {
      document
        .getElementById('section-' + section)
        ?.querySelector('[data-section-edit-open]')
        ?.focus({ preventScroll: true });
    } else addSectionButton?.focus({ preventScroll: true });
  }

  async function saveSection(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    sectionError = '';
    try {
      const change = {
        title: sectionTitle.trim().replace(/^\$/, ''),
        description: sectionDescription,
      };
      if (editing.id)
        await api(`/sections/${encodeURIComponent(editing.id)}`, 'PATCH', {
          ...change,
          revision: editing.revision,
        });
      else await api(`${path}/sections`, 'POST', change);
      void closeSectionEditor();
      refresh();
    } catch (failure) {
      sectionError = failure.message;
    } finally {
      busy = false;
    }
  }

  function orderTask(task, direction) {
    const peers = siblings.get(task.parent_id || '') || [];
    const ordered = columns
      ? peers.filter(({ section_id }) => section_id === task.section_id)
      : peers;
    const current = ordered.findIndex(({ id }) => id === task.id);
    const target = ordered[current + direction];
    if (target) commitTaskOrder(task, target, direction > 0);
  }

  function commitTaskOrder(task, target, after) {
    if (task.id === target.id || task.parent_id !== target.parent_id) return;
    const ordered = siblings.get(task.parent_id || '').map(({ id }) => id);
    const ids = ordered.filter((id) => id !== task.id);
    ids.splice(ids.indexOf(target.id) + (after ? 1 : 0), 0, task.id);
    if (ids.every((id, index) => id === ordered[index])) return;
    run(async () => {
      const revision = board.list_revision ?? (await api(path)).revision;
      await api(`${path}/task-order`, 'POST', {
        revision,
        parent_id: task.parent_id,
        ids,
      });
      refresh();
    });
  }

  function orderSection(section, direction) {
    const from = sections.indexOf(section);
    commitSectionOrder(from, from + direction);
  }

  function commitSectionOrder(from, to) {
    if (from < 0 || to < 0 || from === to || to >= sections.length) return;
    run(async () => {
      const ids = sections.map(({ id }) => id);
      ids.splice(to, 0, ...ids.splice(from, 1));
      const revision = board.list_revision ?? (await api(path)).revision;
      await api(`${path}/sections/reorder`, 'POST', { revision, ids });
      refresh();
    });
  }

  function findSectionDrop({ clientX: x, clientY: y }) {
    const target = document
      .elementFromPoint(x, y)
      ?.closest('.task-section[data-section-id]');
    if (!target || !taskBoard.contains(target)) return null;
    const id = target.dataset.sectionId;
    const from = sections.findIndex((section) => section.id === dragSection);
    const at = sections.findIndex((section) => section.id === id);
    if (from < 0 || at < 0 || from === at) return null;
    const { top, height } = target.getBoundingClientRect();
    const after = y >= top + height / 2;
    const to = at + Number(after) - Number(from < at);
    return from === to ? null : { id, from, to, edge: after ? 'after' : 'before' };
  }

  function startSectionDrag(event, id) {
    if (busy || sectionPointer) {
      event.preventDefault();
      return;
    }
    dragSection = id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    const heading = event.currentTarget.closest('.section-heading');
    const { left, top } = heading.getBoundingClientRect();
    event.dataTransfer.setDragImage(heading, event.clientX - left, event.clientY - top);
  }

  function overSectionDrag(event) {
    if (!dragSection) return;
    sectionDrop = findSectionDrop(event);
    if (sectionDrop) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  }

  function stopSectionDrag() {
    cancelAnimationFrame(sectionScrollFrame);
    sectionScrollFrame = 0;
    sectionPointer = null;
    dragSection = '';
    sectionDrop = null;
  }

  function finishSectionDrop(event) {
    if (!dragSection) return;
    event.preventDefault();
    const point = findSectionDrop(event);
    stopSectionDrag();
    if (point) commitSectionOrder(point.from, point.to);
  }

  function startSectionTouch(event, id) {
    if (busy || !event.isPrimary || event.pointerType === 'mouse') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    sectionPointer = { id: event.pointerId };
    dragSection = id;
  }

  function scrollSectionTouch() {
    sectionScrollFrame = 0;
    const height = window.visualViewport?.height || innerHeight;
    const y = sectionPointer.clientY;
    const distance = Math.min(0, y - 64) + Math.max(0, y - (height - 110));
    if (!distance) return;
    window.scrollBy({
      top: Math.max(-14, Math.min(14, distance / 4)),
      behavior: 'instant',
    });
    sectionDrop = findSectionDrop(sectionPointer);
    sectionScrollFrame = requestAnimationFrame(scrollSectionTouch);
  }

  function moveSectionTouch(event) {
    if (sectionPointer?.id !== event.pointerId) return;
    sectionPointer.clientX = event.clientX;
    sectionPointer.clientY = event.clientY;
    sectionDrop = findSectionDrop(event);
    if (!sectionScrollFrame) scrollSectionTouch();
  }

  function endSectionTouch(event) {
    if (sectionPointer?.id !== event.pointerId) return;
    if (event.type === 'pointerup') finishSectionDrop(event);
    else stopSectionDrag();
  }

  onDestroy(() => {
    stopSectionDrag();
    stopDrag();
  });

  function crossColumn(target) {
    if (!columns || !canWrite || busy || !dragTask || dragTask.parent_id) return null;
    const section = target?.closest('[data-section-id]');
    if (!section || !sectionContainer.contains(section)) return null;
    const id = section.dataset.sectionId;
    return id !== (dragTask.section_id || '') ? id : null;
  }

  function overBoard(event) {
    if (dragSection) return overSectionDrag(event);
    dropColumn = crossColumn(event.target);
    if (dropColumn === null) return;
    dropTask = null;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function dropOnBoard(event) {
    if (dragSection) return finishSectionDrop(event);
    const sectionId = crossColumn(event.target);
    if (sectionId === null) return;
    event.preventDefault();
    moveCard(dragTask, sectionId);
    stopDrag();
  }

  function moveCard(task, sectionId) {
    return run(async () => {
      await api(`${taskPath(task.id)}/section`, 'PUT', {
        revision: task.revision,
        section_id: sectionId || null,
      });
      refresh();
      toast('Task moved.');
    });
  }

  function dragStart(event, task) {
    if (!canWrite || busy) {
      event.preventDefault();
      return;
    }
    dragTask = task;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.id);
  }

  function dragOver(event, task) {
    dropTask = rowDrop(task, event.currentTarget, event.clientY);
    if (!dropTask) return;
    event.preventDefault();
  }

  function rowDrop(task, row, y) {
    if (
      !dragTask ||
      !task ||
      dragTask.id === task.id ||
      dragTask.parent_id !== task.parent_id ||
      (columns && dragTask.section_id !== task.section_id)
    )
      return null;
    const { top, height } = row.getBoundingClientRect();
    return { task, after: y >= top + height / 2 };
  }

  function drop(event, task) {
    if (!dragTask || dropTask?.task.id !== task.id) return;
    event.preventDefault();
    commitTaskOrder(dragTask, task, dropTask.after);
    stopDrag();
  }

  function stopDrag() {
    cancelAnimationFrame(columnScrollFrame);
    columnScrollFrame = 0;
    touchDrag = undefined;
    dragTask = null;
    dropTask = null;
    dropColumn = null;
  }

  function startTouch(event, task) {
    if (!canWrite || busy || !event.isPrimary || event.pointerType === 'mouse') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    touchDrag = { pointer: event.pointerId, task };
    dragTask = task;
  }

  function updateTouchDrop({ clientX: x, clientY: y }) {
    const target = document.elementFromPoint(x, y);
    dropColumn = crossColumn(target);
    const row = target?.closest('#task-list .task[data-id]');
    const task = row && tasks.find(({ id }) => id === row.dataset.id);
    dropTask = dropColumn === null ? rowDrop(task, row, y) : null;
  }

  function scrollColumnsTouch() {
    columnScrollFrame = 0;
    const { left, right, top, bottom } = sectionContainer.getBoundingClientRect();
    const { clientX: x, clientY: y } = touchDrag;
    if (y < top || y > bottom) return;
    const distance = Math.min(0, x - left - 36) + Math.max(0, x - right + 36);
    if (!distance) return;
    sectionContainer.scrollBy({ left: Math.max(-12, Math.min(12, distance / 4)) });
    updateTouchDrop(touchDrag);
    columnScrollFrame = requestAnimationFrame(scrollColumnsTouch);
  }

  function touchMove(event) {
    if (touchDrag?.pointer !== event.pointerId) return;
    touchDrag.clientX = event.clientX;
    touchDrag.clientY = event.clientY;
    updateTouchDrop(touchDrag);
    if (columns && !columnScrollFrame) scrollColumnsTouch();
  }

  function touchEnd(event) {
    if (touchDrag?.pointer !== event.pointerId) return;
    if (event.type === 'pointerup') {
      updateTouchDrop(event);
      if (dropColumn !== null) moveCard(touchDrag.task, dropColumn);
      else if (dropTask) commitTaskOrder(touchDrag.task, dropTask.task, dropTask.after);
    }
    stopDrag();
  }

  async function completeScope(section) {
    await run(async () => {
      const parents = new Set();
      const byId = new Map(tasks.map((task) => [task.id, task]));
      for (const task of tasks) {
        if (task.complete) continue;
        let root = task;
        while (root.parent_id && byId.has(root.parent_id))
          root = byId.get(root.parent_id);
        if (!section || root.section_id === section.id) parents.add(root);
      }
      if (!parents.size) {
        toast('There are no unfinished tasks to complete.');
        return;
      }
      if (parents.size > 50)
        throw Error(
          'Complete smaller sections separately when more than 50 top-level tasks are open.',
        );
      const operations = Array.from(parents, (task) => ({
        op: 'complete',
        id: task.id,
        revision: task.revision,
        complete_subtree: true,
      }));
      const preview = await api('/bulk/preview', 'POST', { operations });
      const count = preview.steps
        .flatMap(({ before }) => before)
        .filter(({ complete }) => !complete).length;
      if (
        !(await confirmAction(
          `Mark ${count} unfinished ${count === 1 ? 'task' : 'tasks'} complete in this ${section ? 'section' : 'list'}, including sub-tasks?`,
          {
            title: 'Mark all tasks complete?',
            acceptLabel: 'Mark all complete',
            onAccept: prepareSound,
          },
        ))
      )
        return;
      const result = await applyBulk(preview);
      if (count)
        completionNotice(
          result.completion_undo,
          true,
          `Completed ${count} ${count === 1 ? 'task' : 'tasks'}`,
        );
      refresh();
    });
  }

  export function completeList() {
    return completeScope();
  }

  async function archiveSection(section) {
    if (
      !(await confirmAction('Archive this section and its tasks?', {
        title: 'Archive section?',
        acceptLabel: 'Archive section',
      }))
    )
      return;
    await run(async () => {
      await api(`/archive/section/${encodeURIComponent(section.id)}`, 'PUT', {
        archive: true,
      });
      refresh();
      toast('Section archived.');
    });
  }

  export async function openArchivedSections() {
    archiveError = '';
    archived = [];
    await loadArchivedSections();
  }

  async function loadArchivedSections() {
    try {
      const result = await api(
        `/overview/sections?list=${encodeURIComponent(listId)}&archived_only=true`,
      );
      if (archived) archived = result;
    } catch (failure) {
      archiveError = failure.message;
    }
  }

  async function restoreSection(section) {
    if (busy) return;
    busy = true;
    archiveError = '';
    try {
      await api(`/archive/section/${encodeURIComponent(section.id)}`, 'PUT', {
        archive: false,
      });
      await loadArchivedSections();
      refresh();
      toast('Section restored.');
    } catch (failure) {
      archiveError = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window
  onpointermove={touchMove}
  onpointerup={touchEnd}
  onpointercancel={touchEnd}
/>

{#snippet sectionEditor()}
  <div class="list-section-editor">
    {#await import('./TaskEditor.svelte')}
      <Loading kind="form" label="Loading section editor" />
    {:then module}
      <module.default
        section
        creating={!editing.id}
        bind:title={sectionTitle}
        bind:description={sectionDescription}
        {busy}
        error={sectionError}
        onsubmit={saveSection}
        oncancel={closeSectionEditor}
      />
    {:catch}
      <p role="alert">Could not load the section editor.</p>
      <button type="button" class="list-section-add" onclick={closeSectionEditor}>
        Close
      </button>
    {/await}
  </div>
{/snippet}

{#snippet rows(children)}
  {#each children as task (captureRowKey(task, board?.ambiguous))}
    {#if showCompleted || !task.complete}
      {@const nested = [
        ...(siblings.get(task.id) || []),
        ...(pendingChildren.get(task.id) || []),
      ]}
      <div
        class="task-branch"
        in:completionEnter={previouslyCompleted.has(task.id)}
        out:completionExit={() => task.complete}
      >
        <TaskRow
          {task}
          {canWrite}
          rowClass={dropTask?.task.id === task.id
            ? dropTask.after
              ? 'task-drop-after'
              : 'task-drop-before'
            : ''}
          reorderable
          openInPanel
          swipeable={!columns}
          onorder={orderTask}
          onmove={(item, mode) => {
            move = { task: item, mode };
          }}
          ondragstart={dragStart}
          ondragover={dragOver}
          ondrop={drop}
          ondragend={stopDrag}
          ongripdown={startTouch}
        />
        {#if nested.length}
          <button
            type="button"
            class="task-tree-toggle muted"
            aria-expanded={!!expanded[task.id]}
            aria-label={`Toggle sub-tasks for ${task.title}`}
            onclick={() => {
              expanded[task.id] = !expanded[task.id];
            }}
          >
            <Icon name="subtasks" size={15} />
            {expanded[task.id] ? 'Hide sub-tasks' : 'Show sub-tasks'}
            <Icon name="chevron-down" size={14} />
          </button>
          {#if expanded[task.id]}
            <div class="task-branch-children">{@render rows(nested)}</div>
          {/if}
        {/if}
      </div>
    {/if}
  {/each}
{/snippet}

{#snippet tasksInSection(section)}
  {@const id = section?.id || ''}
  {@const sectionTasks = [...(groups.get(id) || []), ...(pendingRoots.get(id) || [])]}
  {@const titled = Boolean(section || columns)}
  <div class="section-tasks">
    {@render rows(sectionTasks)}
  </div>
  {#if titled && captureSection !== id && !sectionTasks.some((task) => showCompleted || !task.complete)}
    <p class="list-section-empty">
      {sectionTasks.length ? 'No open tasks' : 'No tasks'}{columns
        ? '.'
        : ' in this section.'}
    </p>
  {/if}
  {#if canWrite && titled}
    {#if captureSection === id}
      {@render captureEditor(id)}
    {:else}
      <button
        type="button"
        class="list-section-add"
        data-section-capture={id}
        aria-label={columns ? `Add task to ${section?.title || 'No section'}` : undefined}
        onclick={() => {
          captureSection = id;
        }}
      >
        <Icon name="plus" size={16} /> Add task
      </button>
    {/if}
  {/if}
{/snippet}

{#snippet captureEditor(id)}
  <DeferredForm
    load={() => import('./Capture.svelte')}
    loadingLabel="Loading task editor"
    {listId}
    sectionId={id}
    {sections}
    inline
    formId={id ? undefined : 'capture-form'}
    onclose={() => {
      captureSection = null;
      if (!id && !columns)
        tick().then(() => document.getElementById('capture-open')?.focus());
      else
        tick().then(() =>
          taskBoard?.querySelector(`[data-section-capture="${CSS.escape(id)}"]`)?.focus(),
        );
    }}
  />
{/snippet}

<section
  id="task-list"
  class="list-board"
  class:list-columns={columns}
  aria-label="Tasks"
  aria-busy={loading}
  bind:this={taskBoard}
  ondragover={overBoard}
  ondragleave={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      sectionDrop = null;
      dropColumn = null;
    }
  }}
  ondrop={dropOnBoard}
>
  {#if error}<p role="alert">
      {error} <button type="button" onclick={refresh}>Retry</button>
    </p>{/if}
  {#if actionError}<p role="alert">{actionError}</p>{/if}
  {#if loading && !board}
    <Loading kind="rows" label="Loading tasks" />
  {:else if board}
    <div class="list-board-toolbar">
      <div class="list-board-summary">
        <h2>Tasks</h2>
        <p>
          {tasks.length - completedCount} open <span aria-hidden="true">·</span>
          {completedCount} completed
        </p>
      </div>
      <div class="list-board-filter" role="group" aria-label="Task filter">
        <button
          type="button"
          aria-pressed={!showCompleted}
          onclick={() => onfilter(false)}
        >
          Open
        </button>
        <button type="button" aria-pressed={showCompleted} onclick={() => onfilter(true)}>
          All
        </button>
      </div>
      {#if canWrite}
        <div class="list-board-actions">
          {#if !editing || editing.id}
            <button
              type="button"
              class="list-add-section"
              data-section-add-open
              bind:this={addSectionButton}
              onclick={() => editSection()}
            >
              <Icon name="plus" size={16} /> Add section
            </button>
          {/if}
          <button
            type="button"
            class="list-add-task"
            id="capture-open"
            aria-expanded={captureSection === ''}
            onclick={() => {
              captureSection = captureSection === '' ? null : '';
            }}
          >
            <Icon name={captureSection === '' ? 'minus' : 'plus'} size={18} />
            {captureSection === '' ? 'Close editor' : 'Add task'}
          </button>
        </div>
      {/if}
    </div>
    {#if canWrite && editing && !editing.id}
      {@render sectionEditor()}
    {/if}
    {#if !columns && canWrite && captureSection === ''}
      {@render captureEditor('')}
    {/if}
    <div
      class="list-section-viewport"
      class:fade-left={columns && fadeLeft}
      class:fade-right={columns && fadeRight}
    >
      <div class="list-sections" bind:this={sectionContainer}>
        <section
          class="task-section"
          data-section-id=""
          data-column-drop={dropColumn === '' || undefined}
          aria-label={columns ? 'No section' : 'Unsectioned tasks'}
        >
          {#if columns}<div class="section-heading"><h3>No section</h3></div>{/if}
          {@render tasksInSection(null)}
        </section>
        {#each sections as section (section.id)}
          {@const counts = stats.get(section.id)}
          {@const isCollapsed =
            !columns && (collapsed[section.id] ?? closedSections.includes(section.id))}
          <section
            id={`section-${section.id}`}
            class="task-section"
            data-section-id={section.id}
            data-section-title={section.title}
            data-section-dragging={dragSection === section.id || undefined}
            data-section-drop={sectionDrop?.id === section.id
              ? sectionDrop.edge
              : undefined}
            data-column-drop={dropColumn === section.id || undefined}
            aria-label={columns ? section.title : undefined}
          >
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="section-heading"
              data-progress={percent(counts)}
              style:--progress={`${percent(counts)}%`}
              oncontextmenu={(event) => sectionMenus[section.id]?.showAt(event)}
              onkeydown={(event) => sectionMenus[section.id]?.shortcut(event)}
            >
              <span class="section-progress-line" aria-hidden="true"></span>
              {#if canWrite && !columns}
                <button
                  type="button"
                  class="section-drag"
                  draggable={!busy}
                  aria-label={`Drag to reorder section ${section.title}`}
                  title="Drag to reorder or use the up and down arrow keys"
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onkeydown={(event) => {
                    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                    event.preventDefault();
                    orderSection(section, event.key === 'ArrowUp' ? -1 : 1);
                  }}
                  ondragstart={(event) => startSectionDrag(event, section.id)}
                  ondragend={stopSectionDrag}
                  onpointerdown={(event) => startSectionTouch(event, section.id)}
                  onpointermove={moveSectionTouch}
                  onpointerup={endSectionTouch}
                  onpointercancel={endSectionTouch}
                  onlostpointercapture={endSectionTouch}
                >
                  ⋮⋮
                </button>
              {/if}
              {#if !columns}
                <details class="section-collapse" open={!isCollapsed}>
                  <summary
                    aria-label={`Toggle section ${section.title}`}
                    onclick={(event) => {
                      event.preventDefault();
                      toggle(section);
                    }}
                  >
                    <Icon name="chevron-down" size={17} />
                  </summary>
                </details>
              {/if}
              <div class="section-heading-copy">
                <h3>
                  <button
                    type="button"
                    data-section-edit-open
                    disabled={!canWrite}
                    onclick={() => editSection(section)}
                  >
                    {columns ? section.title : '$' + (section.slug || section.title)}
                  </button>
                </h3>
              </div>
              {#if !columns}
                <button
                  type="button"
                  class="entity-reference section-reference"
                  title="Copy section reference"
                  onclick={() => copySectionReference(section)}
                >
                  ${section.reference || section.id}
                </button>
              {/if}
              {#if counts?.total}
                <span
                  class="section-progress"
                  aria-label={`${counts.complete} of ${counts.total} leaf tasks complete`}
                  title={`${counts.complete} of ${counts.total} leaf tasks complete`}
                >
                  {percent(counts)}%
                </span>
              {/if}
              <Menu
                label={`Actions for section ${section.title}`}
                bind:this={sectionMenus[section.id]}
              >
                {#if canWrite}
                  <button type="button" onclick={() => editSection(section)}>
                    <Icon name="edit" /> Edit
                  </button>
                  <button type="button" onclick={() => openChecklists(section)}>
                    <Icon name="subtasks" /> Add from checklist…
                  </button>
                  <button
                    type="button"
                    onclick={() => (move = { section, mode: 'section' })}
                  >
                    <Icon name="move" /> Move to list…
                  </button>
                  <button
                    type="button"
                    onclick={() => (move = { section, mode: 'section-tasks' })}
                  >
                    <Icon name="move" /> Move all tasks to…
                  </button>
                  <button type="button" onclick={() => completeScope(section)}>
                    <Icon name="check" /> Mark all tasks complete…
                  </button>
                  <button type="button" onclick={() => orderSection(section, -1)}>
                    <Icon name="arrow-up" />
                    {columns ? 'Move column earlier' : 'Move section up'}
                  </button>
                  <button type="button" onclick={() => orderSection(section, 1)}>
                    <Icon name="arrow-down" />
                    {columns ? 'Move column later' : 'Move section down'}
                  </button>
                {/if}
                {#if columns}
                  <button type="button" onclick={() => copySectionReference(section)}>
                    <Icon name="copy" /> Copy section reference
                  </button>
                {/if}
                <a
                  href={sectionLink(section)}
                  onclick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                      return;
                    event.preventDefault();
                    navigate(sectionLink(section));
                  }}
                >
                  <Icon name="link" /> Permalink
                </a>
                {#if canWrite}
                  <button type="button" onclick={() => archiveSection(section)}>
                    <Icon name="archive-box" /> Archive section…
                  </button>
                {/if}
              </Menu>
            </div>
            {#if !isCollapsed}
              {#if section.description}
                <div class="list-section-description markdown">
                  {#if section.description_html}{@html section.description_html}{:else}{section.description}{/if}
                </div>
              {/if}
              {#if editing?.id === section.id}{@render sectionEditor()}{/if}
              {@render tasksInSection(section)}
            {/if}
          </section>
        {/each}
      </div>
    </div>
    {#if !columns && !sections.length && !pending.length && !tasks.some((task) => showCompleted || !task.complete) && captureSection === null}
      <div class="list-board-empty">
        <EmptyState
          icon={tasks.length ? 'check' : 'list'}
          title={tasks.length ? 'All tasks complete.' : 'No tasks yet.'}
          description={tasks.length || !canWrite
            ? undefined
            : 'Use Add task to start this list.'}
        >
          {#if tasks.length}
            <button class="list-section-add" type="button" onclick={() => onfilter(true)}>
              View completed tasks <Icon name="check" size={15} />
            </button>
          {/if}
        </EmptyState>
      </div>
    {/if}
  {/if}
</section>

{#if checklistPicker && canWrite}
  <DeferredForm
    load={() => import('../organization/ChecklistPicker.svelte')}
    loadingLabel="Loading checklist options"
    {listId}
    {listSlug}
    {sections}
    initialSection={checklistPicker.section}
    onapplied={revealChecklist}
    onclose={() => (checklistPicker = null)}
  />
{/if}

{#if move}
  <DeferredForm
    load={() => import('./MoveDialog.svelte')}
    loadingLabel="Loading move options"
    {...move}
    sourceList={listId}
    onclose={() => {
      move = null;
    }}
  />
{/if}

{#if archived}
  <Dialog
    title="Archived sections"
    variant="archived-sections-dialog"
    onclose={() => (archived = null)}
  >
    {#each archived as section (section.id)}
      <div class="archived-section-row">
        <div>
          <strong>{section.title}</strong>
          <p>{section.description}</p>
        </div>
        <button type="button" onclick={() => restoreSection(section)} disabled={busy}>
          Restore
        </button>
      </div>
    {:else}
      <EmptyState compact icon="archive-box" title="No archived sections in this list." />
    {/each}
    {#if archiveError}<p role="alert">{archiveError}</p>{/if}
    <button
      type="button"
      class="min-h-11"
      onclick={() => {
        archived = null;
      }}
    >
      Close
    </button>
  </Dialog>
{/if}
