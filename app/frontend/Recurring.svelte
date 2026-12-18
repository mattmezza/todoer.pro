<script>
  import { formKeys } from './forms.js';
  import FormActions from './FormActions.svelte';
  import { api } from './api.js';
  import { appState, refresh } from './state.svelte.js';
  import Dialog from './Dialog.svelte';
  import EmptyState from './EmptyState.svelte';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import PageHeader from './PageHeader.svelte';
  import { confirmAction } from './confirmation.svelte.js';
  import { taskHref } from './tasks/task-actions.js';
  import RecurrenceScheduleField from './tasks/RecurrenceScheduleField.svelte';

  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const recurrenceDates = {
    due: 'Due date',
    planned: 'Planned date',
    both: 'Planned and due dates',
  };
  const stateNames = { active: 'Active', paused: 'Paused', stopped: 'Stopped' };
  const dayFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });

  let model = $state(null);
  let loading = $state(true);
  let error = $state('');
  let actionError = $state('');
  let busy = $state(false);
  let recurrenceEdit = $state(null);
  let recurrenceScheduleOn = $state('due');
  let recurrenceError = $state('');
  let filter = $state('');
  let counts = $derived.by(() => {
    const totals = { active: 0, paused: 0, stopped: 0 };
    for (const { series } of model || []) totals[series.state]++;
    return totals;
  });
  let rows = $derived(
    filter ? model.filter(({ series }) => series.state === filter) : model,
  );
  let subtitle = $derived(
    model ? 'Each series keeps one occurrence open at a time.' : '',
  );

  $effect(() => {
    appState.revision;
    const request = new AbortController();
    error = '';
    loading = true;
    api('/recurring', 'GET', undefined, {}, request.signal)
      .then((data) => {
        if (!request.signal.aborted) model = data;
      })
      .catch((failure) => {
        if (!request.signal.aborted) error = failure.message;
      })
      .finally(() => {
        if (!request.signal.aborted) loading = false;
      });
    return () => request.abort();
  });

  async function perform(run) {
    if (busy) return;
    busy = true;
    actionError = '';
    try {
      await run();
    } catch (failure) {
      actionError = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  async function updateSeries(series, next) {
    if (
      next === 'stopped' &&
      !(await confirmAction('Stopping preserves the existing tasks and their history.', {
        title: 'Stop this recurring series?',
        acceptLabel: 'Stop permanently',
      }))
    )
      return;
    await perform(async () => {
      const updated = await api(
        '/series/' + encodeURIComponent(series.id) + '/state',
        'POST',
        {
          revision: series.revision,
          state: next,
        },
      );
      const row = model.find((item) => item.series.id === series.id);
      if (row && updated) row.series = updated;
      refresh();
    });
  }

  function editSeriesSchedule(series, task) {
    recurrenceEdit = { id: series.id, revision: series.revision, title: task.title };
    recurrenceScheduleOn = series.spec.schedule_on ?? 'due';
    recurrenceError = '';
  }

  async function saveSeriesSchedule(event) {
    event.preventDefault();
    if (busy) return;
    const { id, revision } = recurrenceEdit;
    busy = true;
    recurrenceError = '';
    try {
      const series = await api('/series/' + encodeURIComponent(id), 'PATCH', {
        revision,
        schedule_on: recurrenceScheduleOn,
      });
      const row = model.find((item) => item.series.id === id);
      if (row) row.series = series;
      recurrenceEdit = null;
      refresh();
    } catch (failure) {
      recurrenceError = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  function firstDate(local) {
    return local.includes('T')
      ? dateFormat.format(new Date(local + 'Z'))
      : dayFormat.format(new Date(local + 'T12:00:00Z'));
  }

  function describe(rule) {
    if (rule.kind === 'daily')
      return rule.interval_days === 1
        ? 'Every day'
        : 'Every ' + rule.interval_days + ' days';
    if (rule.kind === 'completion_relative')
      return rule.days === 1
        ? 'One day after completion'
        : rule.days + ' days after completion';
    return rule.days.map((day) => weekdays[day - 1]).join(', ');
  }
</script>

<svelte:head><title>Recurring · Todoer</title></svelte:head>

<PageHeader title="Recurring" icon="repeat" {subtitle} />
{#if error}
  <p role="alert" class="planning-filter-error">
    {error} <button type="button" onclick={refresh}>Retry</button>
  </p>
{/if}
{#if actionError}<p role="alert" class="planning-filter-error">{actionError}</p>{/if}
{#if loading && !model}<Loading kind="rows" label="Loading recurring tasks…" />{/if}

<section
  class="recurring-content"
  data-workbench-content
  aria-label="Recurring tasks"
  aria-busy={loading}
>
  {#if model?.length}
    <div
      class="stream-filters recurring-filters"
      role="group"
      aria-label="Filter series by state"
    >
      <button type="button" aria-pressed={filter === ''} onclick={() => (filter = '')}>
        All <span>{model.length}</span>
      </button>
      {#each Object.entries(stateNames) as [state, name] (state)}
        <button
          type="button"
          aria-pressed={filter === state}
          onclick={() => (filter = state)}
        >
          {name} <span>{counts[state]}</span>
        </button>
      {/each}
    </div>
    <ul class="recurring-series-list">
      {#each rows as { series, task, writable, priority } (series.id)}
        <li>
          <span class="stream-row-icon"><Icon name="repeat" size={18} /></span>
          <div class="recurring-series-task">
            <h2>
              <a
                class="task-title priority-title"
                data-priority={priority ?? 3}
                href={taskHref(task)}
              >
                {task.title}
              </a>
            </h2>
            <p class="series-details">
              {describe(series.spec.rule)} ·
              <span class="series-status" data-state={series.state}>
                {stateNames[series.state]}
              </span>
              · {recurrenceDates[series.spec.schedule_on ?? 'due']}
            </p>
            <p class="series-start">
              <Icon name="calendar" size={14} />
              <span>
                First occurrence <time datetime={series.spec.start_local}>
                  {firstDate(series.spec.start_local)}
                </time>
                · {series.spec.timezone} · {series.emitted}
                {series.emitted === 1 ? 'occurrence' : 'occurrences'}
              </span>
            </p>
          </div>
          {#if writable && series.state !== 'stopped'}
            <form
              aria-label={'Manage recurrence for ' + task.title}
              onsubmit={(event) => event.preventDefault()}
            >
              <button
                type="button"
                disabled={busy}
                onclick={() => editSeriesSchedule(series, task)}
              >
                <Icon name="calendar" size={15} /> Edit dates
              </button>
              <button
                type="button"
                disabled={busy}
                onclick={() =>
                  updateSeries(series, series.state === 'active' ? 'paused' : 'active')}
              >
                {series.state === 'active' ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                disabled={busy}
                onclick={() => updateSeries(series, 'stopped')}
              >
                Stop permanently
              </button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
    {#if !rows.length}
      <EmptyState icon="repeat" title={'No ' + filter + ' series.'}>
        <button type="button" class="page-action" onclick={() => (filter = '')}>
          Show all series
        </button>
      </EmptyState>
    {/if}
    {#if recurrenceEdit}
      {@const close = () => {
        if (!busy) recurrenceEdit = null;
      }}
      <Dialog title="Edit recurring dates" variant="task-schedule-dialog" onclose={close}>
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
        <form onkeydown={formKeys} class="entry-form" onsubmit={saveSeriesSchedule}>
          <p>{recurrenceEdit.title}</p>
          <RecurrenceScheduleField bind:value={recurrenceScheduleOn} disabled={busy} />
          <FormActions {busy} oncancel={close} submitLabel="Save" />
          {#if recurrenceError}<p role="alert">{recurrenceError}</p>{/if}
        </form>
      </Dialog>
    {/if}
  {:else if model}
    <EmptyState
      icon="repeat"
      title="No recurring tasks yet"
      description="Open a task and choose ‘Repeat this task’ in its Planning panel."
    />
  {/if}
</section>
