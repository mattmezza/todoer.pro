<script>
  import Icon from '../Icon.svelte';
  import CompletionButton from '../tasks/CompletionButton.svelte';
  import {
    completionEnter,
    completionExit,
    completionMotion,
  } from '../tasks/completion-motion.js';
  import TaskMenu from '../tasks/TaskMenu.svelte';
  import TaskIndicators from '../TaskIndicators.svelte';
  import { appState, openTask, refresh, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { changeCompletion, taskHref, writableList } from '../tasks/task-actions.js';
  import { pixelsAt } from './layout.js';

  let {
    entry,
    month = false,
    agenda = false,
    layout,
    wasComplete = false,
    isComplete,
    onplan,
    onmove,
    ondragstart,
    ondragend,
  } = $props();
  let task = $derived(entry.task);
  let priority = $derived(entry.schedule.priority ?? 3);
  let canWrite = $derived(entry.writable ?? writableList(appState.session, task.list_id));
  let busy = $state(false);
  let menu;

  function open(event) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openTask(task.public_reference || task.id);
  }

  async function perform(action) {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (failure) {
      if (failure.status === 409) refresh();
      toast(failure.message);
    } finally {
      busy = false;
    }
  }

  function complete() {
    return perform(() =>
      changeCompletion(
        { ...task, subtask_count: entry.subtask_count },
        !task.complete,
        false,
        confirmAction,
      ),
    );
  }
</script>

{#snippet title()}
  {#if priority !== 3}<span
      class="calendar-priority"
      data-priority={priority}
      aria-label={`P${priority} priority`}
    >
      <span class="sr-only">P{priority}</span>
    </span>{/if}{month && entry.local_time ? `${entry.local_time} ` : ''}{task.title}
{/snippet}

{#snippet indicators()}
  <TaskIndicators comments={entry.comment_count} subtasks={entry.subtask_count} />
{/snippet}

{#if month}
  <a
    class="calendar-month-task"
    class:is-complete={task.complete}
    use:completionMotion={task}
    in:completionEnter|global={wasComplete && !task.complete}
    out:completionExit|global={isComplete}
    data-rank={priority}
    data-task-id={task.id}
    href={taskHref(task)}
    title={task.title}
    aria-label={task.title}
    onclick={open}
    oncontextmenu={(event) => menu?.showAt(event)}
    onkeydown={(e) => menu?.keyboard(e)}
    draggable={canWrite}
    ondragstart={(event) => ondragstart(event, entry)}
    {ondragend}
  >
    <span
      class="calendar-month-task-title priority-title"
      data-completion-title
      data-priority={priority}
    >
      {@render title()}
    </span>
    {@render indicators()}
  </a>
{:else}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the task actions are available through the focusable link) -->
  <article
    class="workbench-task calendar-event"
    use:completionMotion={task}
    in:completionEnter|global={wasComplete && !task.complete}
    out:completionExit|global={isComplete}
    data-rank={priority}
    class:is-complete={task.complete}
    class:calendar-timed-event={layout}
    data-task-id={task.id}
    data-planning-task={task.id}
    draggable={canWrite && !busy}
    ondragstart={(event) => ondragstart(event, entry)}
    oncontextmenu={(event) => menu?.showAt(event)}
    onkeydown={(e) => menu?.keyboard(e)}
    {ondragend}
    style:top={layout ? `${pixelsAt(layout.start)}px` : null}
    style:height={layout
      ? `${Math.max(28, pixelsAt(Math.min(layout.end, 1440) - layout.start))}px`
      : null}
    style:left={layout ? `calc(${(layout.column * 100) / layout.columns}% + 4px)` : null}
    style:width={layout ? `calc(${100 / layout.columns}% - 10px)` : null}
  >
    {#if agenda}<span class="agenda-time">{entry.local_time || 'All day'}</span>{/if}
    <CompletionButton
      class="workbench-check"
      size={11}
      complete={task.complete}
      disabled={!canWrite || busy}
      aria-label={`${task.complete ? 'Reopen' : 'Complete'} ${task.title}`}
      onclick={complete}
    />
    <div class="workbench-task-copy">
      <a
        class="priority-title"
        data-completion-title
        class:is-complete={task.complete}
        data-priority={priority}
        href={taskHref(task)}
        aria-label={task.title}
        title={entry.local_time ? `${entry.local_time} · ${task.title}` : task.title}
        onclick={open}
        draggable={false}
      >
        {@render title()}
      </a>
      {#if layout && layout.end - layout.start >= 60}<span class="calendar-time">
          {entry.local_time}
        </span>{/if}
    </div>
    {@render indicators()}
    {#if canWrite}
      <button
        type="button"
        class="plan-time-action"
        aria-label={`Plan date and time for ${task.title}`}
        title={entry.local_time ? `Planned at ${entry.local_time}` : 'Plan date and time'}
        onclick={() => onplan(entry)}
      >
        <Icon name="clock" size={15} />
      </button>
    {/if}
  </article>
{/if}

<TaskMenu
  class="calendar-event-menu"
  hideTrigger
  bind:this={menu}
  {task}
  {canWrite}
  {busy}
  {onmove}
  {perform}
  onopen={open}
>
  <button type="button" onclick={() => onplan(entry)}>
    <Icon name="clock" /> Plan date and time…
  </button>
  <button type="button" disabled={busy} onclick={complete}>
    <Icon name="check" />
    {task.complete ? 'Reopen' : 'Complete task'}
  </button>
</TaskMenu>
