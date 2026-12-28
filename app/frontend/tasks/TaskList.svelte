<script>
  import DeferredForm from '../DeferredForm.svelte';
  import EmptyState from '../EmptyState.svelte';
  import { tick, untrack } from 'svelte';
  import { api } from '../api.js';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import Menu from '../Menu.svelte';
  import { navigate, refresh, appState, toast } from '../state.svelte.js';
  import TaskRow from './TaskRow.svelte';
  import { confirmAction } from '../confirmation.svelte.js';
  import { applyBulk } from './task-actions.js';
  import { prepareSound, playCompletion } from './completion-sound.js';
  import { completionEnter, completionExit } from './completion-motion.js';

  let { listId, canWrite = true, showCompleted = false, onfilter } = $props();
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
  let sectionMenus = {};
  let archiveError = $state('');
  let dragTask = $state(null);
  let dropTask = $state(null);
  let dragSection = $state('');
  let touchDrag;
  let path = $derived(`/lists/${encodeURIComponent(listId)}`);
  let sections = $derived(board?.sections || []);
  let tasks = $derived(board?.tasks || []);
  let completedCount = $derived(tasks.filter((task) => task.complete).length);
  let siblings = $derived(Map.groupBy(tasks, (task) => task.parent_id || ''));
  let groups = $derived(
    Map.groupBy(siblings.get('') || [], (task) => task.section_id || ''),
  );
  let stats = $derived(sectionStats());
  let closedSections = $derived(appState.session?.prefs?.collapsed_sections || []);

  $effect(() => {
    const current = path;
    appState.revision;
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
        board = { ...result, list_id: listId };
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    return () => controller.abort();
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
    tick().then(() =>
      document
        .getElementById('section-' + section.id)
        ?.scrollIntoView({ block: 'start' }),
    );
  });

  function sectionLink(section) {
    const url = new URL(appState.url);
    url.searchParams.set('section', section.reference || section.id);
    return url.pathname + url.search;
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
    if (section && (collapsed[section.id] ?? closedSections.includes(section.id)))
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
    const ordered = siblings.get(task.parent_id || '') || [];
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
    const target = sections[sections.indexOf(section) + direction];
    if (target) commitSectionOrder(section.id, target.id, direction > 0);
  }

  function commitSectionOrder(id, target, after) {
    if (id === target) return;
    run(async () => {
      const ids = sections.map((section) => section.id).filter((item) => item !== id);
      ids.splice(ids.indexOf(target) + (after ? 1 : 0), 0, id);
      const revision = board.list_revision ?? (await api(path)).revision;
      await api(`${path}/sections/reorder`, 'POST', { revision, ids });
      refresh();
    });
  }

  function dragStart(event, task) {
    dragTask = task;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.id);
  }

  function dragOver(event, task) {
    if (!dragTask || dragTask.id === task.id || dragTask.parent_id !== task.parent_id)
      return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    dropTask = { task, after: event.clientY >= box.top + box.height / 2 };
  }

  function drop(event, task) {
    if (!dragTask || dropTask?.task.id !== task.id) return;
    event.preventDefault();
    commitTaskOrder(dragTask, task, dropTask.after);
    stopDrag();
  }

  function stopDrag() {
    dragTask = null;
    dropTask = null;
  }

  function startTouch(event, task) {
    if (event.pointerType === 'mouse') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    touchDrag = { pointer: event.pointerId, task };
    dragTask = task;
  }

  function touchMove(event) {
    if (touchDrag?.pointer !== event.pointerId) return;
    const row = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest('#task-list .task[data-id]');
    const task = row && tasks.find(({ id }) => id === row.dataset.id);
    if (!task || task.id === dragTask.id || task.parent_id !== dragTask.parent_id) return;
    const bounds = row.getBoundingClientRect();
    dropTask = { task, after: event.clientY >= bounds.top + bounds.height / 2 };
  }

  function touchEnd(event) {
    if (touchDrag?.pointer !== event.pointerId) return;
    if (event.type === 'pointerup' && dropTask)
      commitTaskOrder(touchDrag.task, dropTask.task, dropTask.after);
    touchDrag = undefined;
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
      await applyBulk(preview);
      if (count) playCompletion(true);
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
  {#each children as task (task.id)}
    {#if showCompleted || !task.complete}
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
        {#if siblings.has(task.id)}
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
            {siblings.get(task.id).length}
            {siblings.get(task.id).length === 1 ? 'sub-task' : 'sub-tasks'}
            <Icon name="chevron-down" size={14} />
          </button>
          {#if expanded[task.id]}
            <div class="task-branch-children">{@render rows(siblings.get(task.id))}</div>
          {/if}
        {/if}
      </div>
    {/if}
  {/each}
{/snippet}

{#snippet tasksInSection(section)}
  {@const id = section?.id || ''}
  <div class="section-tasks">{@render rows(groups.get(id) || [])}</div>
  {#if section && captureSection !== id && !(groups.get(id) || []).some((task) => showCompleted || !task.complete)}
    <p class="list-section-empty">
      {groups.get(id)?.length
        ? 'No open tasks in this section.'
        : 'No tasks in this section.'}
    </p>
  {/if}
  {#if canWrite}
    {#if section && captureSection === id}
      {@render captureEditor(id)}
    {:else if section}
      <button
        type="button"
        class="list-section-add"
        data-section-capture={id}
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
      if (!id) tick().then(() => document.getElementById('capture-open')?.focus());
    }}
  />
{/snippet}

<section id="task-list" class="list-board" aria-label="Tasks" aria-busy={loading}>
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
    {#if canWrite && captureSection === ''}
      {@render captureEditor('')}
    {/if}
    <section class="task-section" data-section-id="" aria-label="Unsectioned tasks">
      {@render tasksInSection(null)}
    </section>
    {#if !sections.length && !tasks.some((task) => showCompleted || !task.complete) && captureSection === null}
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
    {#each sections as section (section.id)}
      {@const counts = stats.get(section.id)}
      {@const isCollapsed = collapsed[section.id] ?? closedSections.includes(section.id)}
      <section
        id={`section-${section.id}`}
        class="task-section"
        data-section-id={section.id}
        data-section-title={section.title}
      >
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="section-heading"
          data-progress={percent(counts)}
          style:--progress={`${percent(counts)}%`}
          oncontextmenu={(event) => sectionMenus[section.id]?.showAt(event)}
          onkeydown={(event) => sectionMenus[section.id]?.shortcut(event)}
          ondragover={(event) => {
            if (dragSection && dragSection !== section.id) event.preventDefault();
          }}
          ondrop={(event) => {
            if (!dragSection) return;
            event.preventDefault();
            const box = event.currentTarget.getBoundingClientRect();
            commitSectionOrder(
              dragSection,
              section.id,
              event.clientY > box.top + box.height / 2,
            );
            dragSection = '';
          }}
        >
          <span class="section-progress-line" aria-hidden="true"></span>
          {#if canWrite}
            <button
              type="button"
              class="section-drag"
              draggable="true"
              aria-label={`Drag to reorder section ${section.title}`}
              ondragstart={(event) => {
                event.dataTransfer.setData('text/plain', section.id);
                dragSection = section.id;
              }}
              ondragend={() => {
                dragSection = '';
              }}
            >
              ⋮⋮
            </button>
          {/if}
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
          <div class="section-heading-copy">
            <h3>
              <button
                type="button"
                data-section-edit-open
                disabled={!canWrite}
                onclick={() => editSection(section)}
              >
                ${section.slug || section.title}
              </button>
            </h3>
          </div>
          <button
            type="button"
            class="entity-reference section-reference"
            title="Copy section reference"
            onclick={async () => {
              try {
                await navigator.clipboard.writeText(
                  '$' + (section.reference || section.id),
                );
                toast('Section reference copied.');
              } catch (failure) {
                actionError = failure.message;
              }
            }}
          >
            ${section.reference || section.id}
          </button>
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
              <button type="button" onclick={() => (move = { section, mode: 'section' })}>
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
                <Icon name="arrow-up" /> Move section up
              </button>
              <button type="button" onclick={() => orderSection(section, 1)}>
                <Icon name="arrow-down" /> Move section down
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
  {/if}
</section>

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
