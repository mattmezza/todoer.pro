<script>
  import Icon from './Icon.svelte';
  import CompletionButton from './tasks/CompletionButton.svelte';
  import { completionExit, completionMotion } from './tasks/completion-motion.js';
  import TaskMenu from './tasks/TaskMenu.svelte';
  import PendingTaskStatus from './tasks/PendingTaskStatus.svelte';
  import { trackCaptureRow } from './tasks/capture-rows.js';
  import TaskIndicators from './TaskIndicators.svelte';
  import { appState, openTask, refresh } from './state.svelte.js';
  import {
    changeCompletion,
    taskHref,
    writableList,
    priorityNames,
    scheduleLabel,
  } from './tasks/task-actions.js';
  import { confirmAction } from './confirmation.svelte.js';
  import { momentDate } from './tasks/placement.js';

  let { entry, inbox, singleDay = false, actions, onmove, rollObserver } = $props();

  let task = $derived(entry.task);
  let pending = $derived(task.pendingCapture);
  let priority = $derived(entry.schedule.priority ?? 3);
  let date = $derived(momentDate(entry.schedule.planned));
  let due = $derived(momentDate(entry.schedule.due));
  let time = $derived(entry.local_time || entry.schedule.planned?.local?.slice(11, 16));
  let duration = $derived(entry.duration_minutes);
  let canWrite = $derived(entry.writable ?? writableList(appState.session, task.list_id));
  let selected = $derived(
    [task.id, task.public_reference]
      .filter(Boolean)
      .includes(appState.url.searchParams.get('task')),
  );
  let busy = $state(false);
  let error = $state('');
  let menu = $state();
  let autoSettling = false;
  let row;
  $effect(() => {
    if (!rollObserver) return;
    const observer = rollObserver;
    const node = row;
    observer.observe(node);
    return () => observer.unobserve(node);
  });

  function open() {
    openTask(task.public_reference || task.id);
  }

  function openFromRow(event) {
    if (pending) return;
    const target = event.target;
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    if (
      target.closest('button, summary, details, dialog') ||
      (target.closest('a') && !target.closest('a.task-title'))
    )
      return;
    event.preventDefault();
    open();
  }

  function context(event) {
    if (event.target.closest('button, summary, details, .menu-items')) return;
    menu?.showAt(event);
  }

  async function write(run) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await run();
    } catch (failure) {
      error = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  function complete() {
    write(async () => {
      const saved = await changeCompletion(
        { ...task, subtask_count: entry.subtask_count },
        !task.complete,
        false,
        confirmAction,
      );
      autoSettling =
        inbox && appState.session.prefs.auto_settle_completed && saved?.complete;
    });
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the title link opens the same panel) -->
<article
  bind:this={row}
  use:completionMotion={task}
  use:trackCaptureRow={pending?.key}
  out:completionExit={() => autoSettling}
  class={inbox
    ? 'task spa-entry workbench-task inbox-task'
    : 'task spa-entry planning-task'}
  class:is-complete={task.complete}
  class:is-selected={selected}
  class:pending-task={pending}
  data-task-id={task.id}
  data-planning-task={task.id}
  data-id={task.id}
  data-complete={task.complete}
  data-pending-capture={pending?.key}
  aria-busy={busy}
  onclick={openFromRow}
  oncontextmenu={context}
  onkeydown={(e) => menu?.keyboard(e)}
>
  {#if canWrite}
    <CompletionButton
      class={inbox ? 'workbench-check' : 'planning-completion'}
      size={13}
      complete={task.complete}
      aria-label={task.complete ? 'Reopen task' : 'Complete task'}
      disabled={busy || !!pending}
      onclick={complete}
    />
  {:else}
    <span class={inbox ? 'workbench-check' : 'planning-completion'} aria-hidden="true">
      {task.complete ? '✓' : ''}
    </span>
  {/if}
  <div class={inbox ? 'workbench-task-copy' : 'task-content'}>
    <a
      class="task-title priority-title"
      data-completion-title
      href={pending ? undefined : taskHref(task)}
      data-priority={priority}
    >
      {task.title}
    </a>
    {#if task.description}
      {#if inbox}
        <p class="inbox-description">{task.description}</p>
      {:else}
        <div class="planning-task-description markdown">
          {#if entry.description_html}{@html entry.description_html}{:else}{task.description}{/if}
        </div>
      {/if}
    {/if}
    {#if inbox}
      <div class="inbox-meta">
        {#if task.list_id === appState.session.inbox_id}
          <span class="inbox-location"><Icon name="inbox" size={13} />Inbox</span>
        {:else}
          <span class="inbox-location">
            <Icon name="spaces" size={13} />{entry.space
              ? '@' + entry.space + ' / '
              : ''}#{entry.list}
          </span>
        {/if}
        {#if date}<span>
            <Icon name="calendar" size={13} />Planned
            <time datetime={date}>{scheduleLabel(entry.schedule.planned)}</time>{time
              ? ' · ' + time
              : ''}
          </span>{/if}
        {#if due}<span>
            <Icon name="flag" size={13} />Due
            <time datetime={due}>{scheduleLabel(entry.schedule.due)}</time>
          </span>{/if}
        {#if duration}<span><Icon name="clock" size={13} />{duration} min</span>{/if}
        {#each entry.tags || [] as tag}<span class="inbox-tag">+{tag}</span>{/each}
        <span class="inbox-priority" data-priority={priority}>P{priority}</span>
      </div>
    {/if}
  </div>
  {#if inbox}
    <TaskIndicators
      comments={entry.comment_count}
      subtasks={entry.subtask_count}
      attachments={entry.attachment_count}
    />
    {#if canWrite}{@render actions?.(pending)}{/if}
  {:else}
    <span class="planning-row-meta">
      <span class="task-priority-summary" data-priority={priority}>
        <Icon name="flag" /> P{priority} · {priorityNames[priority]}
      </span>
      {#if date}<span class="planning-date">
          <Icon name={time ? 'clock' : 'calendar'} size={15} />
          <time datetime={time ? date + 'T' + time : date} title={date}>
            {singleDay ? time || 'All day' : scheduleLabel(entry.schedule.planned)}
          </time>
          {#if time && !singleDay}<span>{time}</span>{/if}
        </span>{/if}
      {#if due}<span class="planning-date planning-due">
          <Icon name="flag" size={15} />
          Due <time datetime={due}>{scheduleLabel(entry.schedule.due)}</time>
        </span>{/if}
      <TaskIndicators comments={entry.comment_count} subtasks={entry.subtask_count} />
    </span>
  {/if}
  {#if pending}
    <PendingTaskStatus {pending} class="stream-task-menu" />
  {:else}
    <TaskMenu
      class="stream-task-menu"
      bind:this={menu}
      {task}
      {canWrite}
      {busy}
      {onmove}
      perform={write}
      onopen={open}
    >
      <button type="button" disabled={busy} onclick={complete}>
        <Icon name="check" />{task.complete ? 'Reopen task' : 'Complete task'}
      </button>
    </TaskMenu>
  {/if}
  {#if error}<p class="task-row-error" role="alert">{error}</p>{/if}
</article>
