<script>
  import { formKeys } from './forms.js';
  import FormActions from './FormActions.svelte';
  import DeferredForm from './DeferredForm.svelte';
  import PlanChoices from './PlanChoices.svelte';
  import { untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, refresh, capture, toast, navigate } from './state.svelte.js';
  import Export from './organization/Export.svelte';
  import Dialog from './Dialog.svelte';
  import Dropdown from './Dropdown.svelte';
  import EmptyState from './EmptyState.svelte';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import SpaceFilters from './SpaceFilters.svelte';
  import StreamTask from './StreamTask.svelte';
  import { confirmAction } from './confirmation.svelte.js';
  import { addDays, localParts, momentDate, savePlacement } from './tasks/placement.js';
  import { taskHref, taskPath } from './tasks/task-actions.js';
  import RecurrenceScheduleField from './tasks/RecurrenceScheduleField.svelte';

  let { path } = $props();
  const ranges = [
    ['past', 'Past'],
    ['previous', 'Prev week'],
    ['wtn', 'Week so far'],
    ['yesterday', 'Yesterday'],
    ['today', 'Today'],
    ['tomorrow', 'Tomorrow'],
    ['wte', 'Rest of week'],
    ['next', 'Next week'],
    ['upcoming', 'Upcoming'],
  ];
  const priorityLabels = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const locales = Intl.supportedValuesOf?.('timeZone') || [];
  const dayLength = 86_400_000;
  const recurrenceDates = {
    due: 'Due date',
    planned: 'Planned date',
    both: 'Planned and due dates',
  };

  let inbox = $derived(path === '/inbox');
  let recurring = $derived(path === '/recurring');
  let timeline = $derived(!inbox && !recurring);
  let prefs = $derived(appState.session.prefs);
  let params = $derived(appState.url.searchParams);
  let timezone = $derived((timeline && params.get('tz')) || prefs.timezone);
  let calendarZone = $derived(model?.timezone || timezone);
  let range = $derived(
    params.get('range') || (path === '/upcoming' ? 'upcoming' : 'today'),
  );
  let spaces = $derived(params.get('spaces') || '');
  let priorities = $derived(
    new Set(
      (params.get('prio') || '').split(',').filter((value) => /^[0-4]$/.test(value)),
    ),
  );
  let url = $derived(
    inbox
      ? '/inbox?limit=40'
      : recurring
        ? '/recurring'
        : '/timeline?' + new URLSearchParams({ range, tz: timezone, spaces }),
  );
  let title = $derived(
    inbox
      ? 'Inbox'
      : recurring
        ? 'Recurring'
        : ranges.find(([key]) => key === range)?.[1] || model?.label || 'Today',
  );
  let today = $derived(inbox ? localParts(timezone).date : '');
  let model = $state(null);
  let loadedUrl = $state('');
  let loading = $state(true);
  let error = $state('');
  let actionError = $state('');
  let moreError = $state('');
  let moreButton = $state();
  let morePending = $state(false);
  let busy = $state(false);
  let recurrenceEdit = $state(null);
  let recurrenceScheduleOn = $state('due');
  let recurrenceError = $state('');
  let editing = $state(null);
  let moving = $state(null);
  let exporting = $state(false);
  let zoneOpen = $state(false);
  let rangeNav = $state();
  let pageCount = 1;
  let controller;

  let timelineRows = $derived.by(() =>
    [...(model?.entries || [])]
      .sort(
        (a, b) =>
          (a.schedule.priority ?? 3) - (b.schedule.priority ?? 3) ||
          momentDate(a.schedule.planned).localeCompare(momentDate(b.schedule.planned)) ||
          a.task.id.localeCompare(b.task.id),
      )
      .filter(
        ({ schedule }) =>
          !priorities.size || priorities.has(String(schedule.priority ?? 3)),
      ),
  );
  let inboxRows = $derived.by(() => {
    if (!inbox || !model) return [];
    const instant = Date.now();
    let priorTime;
    let priorGroup;
    return model.entries.map((entry) => {
      const group = inboxGroup(entry.created_at, instant);
      const elapsed = priorTime && entry.created_at ? priorTime - entry.created_at : 0;
      const row = {
        entry,
        heading: group === priorGroup ? '' : group,
        gap: elapsed >= 6 * 3600 ? gapText(elapsed) : '',
      };
      priorTime = entry.created_at;
      priorGroup = group;
      return row;
    });
  });
  let planChoices = $derived.by(() => {
    if (!inbox) return [];
    const day = new Date(today + 'T12:00:00Z');
    const weekOffset = ((day.getUTCDay() || 7) - prefs.week_start + 7) % 7;
    day.setUTCMonth(day.getUTCMonth() + 1, 1);
    return [
      ['Today', today],
      ['Tomorrow', addDays(today, 1)],
      ['Next week', addDays(today, 7 - weekOffset)],
      ['In 2 weeks', addDays(today, 14)],
      ['Next month', day.toISOString().slice(0, 10)],
    ];
  });

  $effect(() => {
    const endpoint = url;
    appState.revision;
    const request = new AbortController();
    controller = request;
    untrack(() => load(endpoint, request.signal));
    return () => request.abort();
  });

  $effect(() => {
    if (!moreButton || !model?.next || loading || moreError) return;
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) older();
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(moreButton);
    return () => observer.disconnect();
  });

  $effect(() => {
    const current = range;
    if (!rangeNav || !current) return;
    const active = rangeNav.querySelector('[aria-current="page"]');
    if (!active) return;
    rangeNav.scrollLeft =
      active.offsetLeft -
      rangeNav.offsetLeft -
      (rangeNav.clientWidth - active.offsetWidth) / 2;
  });

  let rollObserver = $state();
  function rollInbox(content) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const main = content.closest('main');
    const toolbar = main.querySelector('[data-workbench-toolbar]');
    const visible = new Set();
    let frame = 0;
    const clamp = (value) => Math.min(1, Math.max(0, value));
    const update = () => {
      frame = 0;
      const viewport = window.innerHeight;
      main.classList.toggle(
        'inbox-has-more-below',
        document.documentElement.scrollHeight - (window.scrollY + viewport) > 8,
      );
      if (motion.matches) {
        for (const row of visible) row.style.removeProperty('--inbox-roll-scale');
        return;
      }
      const top = Math.max(0, toolbar.getBoundingClientRect().bottom - 8);
      const topRoll = clamp(window.scrollY / 80);
      const measurements = [...visible].map((row) => {
        const bounds = row.getBoundingClientRect();
        const center = bounds.top + bounds.height / 2;
        const proximity = clamp(
          Math.min(
            1 - topRoll * (1 - clamp((center - top) / 220)),
            (viewport - center) / 220,
          ),
        );
        return [row, 0.96 + 0.04 * proximity];
      });
      for (const [row, scale] of measurements) {
        row.style.setProperty('--inbox-roll-scale', String(scale));
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const intersection = new IntersectionObserver(
      (records) => {
        for (const { target, isIntersecting } of records) {
          if (isIntersecting) visible.add(target);
          else visible.delete(target);
        }
        schedule();
      },
      { rootMargin: '240px 0px' },
    );
    rollObserver = {
      observe(node) {
        intersection.observe(node);
        schedule();
      },
      unobserve(node) {
        intersection.unobserve(node);
        visible.delete(node);
        schedule();
      },
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    motion.addEventListener('change', schedule);
    schedule();
    return {
      destroy() {
        cancelAnimationFrame(frame);
        intersection.disconnect();
        rollObserver = undefined;
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
        motion.removeEventListener('change', schedule);
        main.classList.remove('inbox-has-more-below');
      },
    };
  }

  async function load(endpoint, signal) {
    error = '';
    loading = true;
    morePending = false;
    try {
      const data = await api(endpoint, 'GET', undefined, {}, signal);
      if (inbox) {
        for (let page = 1; page < pageCount && data.next; page++) {
          const next = await inboxPage(endpoint, data.next, signal);
          appendInbox(data, next);
        }
      }
      if (!signal.aborted) {
        model = data;
        loadedUrl = endpoint;
        moreError = '';
      }
    } catch (failure) {
      if (!signal.aborted) error = failure.message;
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  function inboxPage(endpoint, cursor, signal) {
    return api(
      endpoint + '&before=' + encodeURIComponent(cursor),
      'GET',
      undefined,
      {},
      signal,
    );
  }

  function appendInbox(current, next) {
    const ids = new Set(current.entries.map(({ task }) => task.id));
    current.entries.push(...next.entries.filter(({ task }) => !ids.has(task.id)));
    current.next = next.next;
  }

  async function older() {
    if (loading || morePending || !model?.next) return;
    morePending = true;
    moreError = '';
    const current = model;
    const signal = controller.signal;
    try {
      const data = await inboxPage(url, current.next, signal);
      if (!signal.aborted && current === model) {
        appendInbox(current, data);
        pageCount++;
      }
    } catch (failure) {
      if (!signal.aborted) moreError = failure.message;
    } finally {
      if (!signal.aborted) morePending = false;
    }
  }

  function inboxGroup(timestamp, now) {
    if (!timestamp) return 'Earlier';
    const instant = new Date(timestamp * 1000);
    const { date, hour } = localParts(timezone, instant);
    const localDay = new Date(date + 'T12:00:00Z');
    const currentDay = new Date(today + 'T12:00:00Z');
    const days = (currentDay - localDay) / dayLength;
    if (days <= 0) {
      if (now - instant.getTime() < 3600_000) return 'Just now';
      return hour < 12 ? 'This morning' : 'Earlier today';
    }
    if (days === 1) return 'Yesterday';
    if (days === 2) return 'Two days ago';
    const weekOffset = ((currentDay.getUTCDay() || 7) - prefs.week_start + 7) % 7;
    if (days <= weekOffset) return 'Earlier this week';
    if (days < weekOffset + 7) {
      return (
        'Last ' +
        new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(
          localDay,
        )
      );
    }
    if (date.slice(0, 7) === today.slice(0, 7)) return 'Earlier this month';
    return new Intl.DateTimeFormat('en', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(localDay);
  }

  function gapText(seconds) {
    const hours = Math.floor(seconds / 3600);
    const days = Math.floor(hours / 24);
    if (days < 1) return `${hours} hours between captures`;
    if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'} between captures`;
    if (days < 56) return `${Math.floor(days / 7)} weeks between captures`;
    const months = Math.floor(days / 30);
    return `${months} ${months === 1 ? 'month' : 'months'} between captures`;
  }

  function href(values) {
    const query = new URLSearchParams(params);
    query.delete('task');
    for (const [name, value] of Object.entries(values)) {
      if (value) query.set(name, value);
      else query.delete(name);
    }
    return query.size ? path + '?' + query : path;
  }

  function filterSpace(id) {
    const selected = new Set(
      model.spaces.filter((item) => item.selected).map((item) => item.id),
    );
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    return href({ spaces: [...selected].join(',') });
  }

  function filterPriority(priority) {
    const selected = new Set(priorities);
    if (priority === '') selected.clear();
    else if (selected.has(priority)) selected.delete(priority);
    else selected.add(priority);
    navigate(href({ prio: [...selected].sort().join(',') }));
  }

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

  async function settle(task) {
    const endpoint = taskPath(task.id) + '/inbox';
    await api(endpoint, 'PUT', { settled: true });
    if (model) model.entries = model.entries.filter((entry) => entry.task.id !== task.id);
    refresh();
    toast('Settled · ' + task.title, async () => {
      await api(endpoint, 'PUT', { settled: false });
      refresh();
    });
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

<svelte:head><title>{title} · Todoer</title></svelte:head>

<header class="planning-welcome" class:workbench-heading={inbox}>
  <div>
    <h1>{title}</h1>
    <p class="planning-intro">
      {#if inbox}A place for new tasks. Give each one your attention, then settle it.
      {:else if recurring}Make time for what repeats.
      {:else if title === 'Today'}One thing at a time. Start with what matters most.
      {:else}A little look ahead, at your own pace.{/if}
    </p>
    {#if timeline}
      <Dropdown
        class="planning-zone"
        bind:open={zoneOpen}
        summary={{ class: 'planning-timezone', title: 'Temporarily change timezone' }}
      >
        {#snippet trigger()}
          {calendarZone}{calendarZone !== prefs.timezone ? ' · temporary' : ''}
        {/snippet}
        {#key timezone}
          <form
            onsubmit={(event) => {
              event.preventDefault();
              zoneOpen = false;
              navigate(href({ tz: event.currentTarget.elements.tz.value.trim() }));
            }}
          >
            <label for="stream-timezone">View in timezone</label>
            <input
              id="stream-timezone"
              name="tz"
              value={timezone}
              list="planning-zones"
              required
              autocomplete="off"
            />
            <datalist id="planning-zones">
              {#each locales as zone}<option value={zone}></option>{/each}
            </datalist>
            <div>
              <button type="submit">Apply</button>
              <a href={href({ tz: '' })} onclick={() => (zoneOpen = false)}>
                Use account timezone
              </a>
            </div>
          </form>
        {/key}
      </Dropdown>
    {/if}
  </div>
  {#if inbox}
    <button
      type="button"
      class="workbench-export"
      data-export-workbench
      aria-label="Export Inbox"
      title="Export…"
      onclick={() => (exporting = true)}
    >
      <Icon name="download" />
    </button>
  {/if}
</header>

{#if inbox}
  <div data-workbench-toolbar>
    <button
      type="button"
      class="inbox-capture"
      onclick={() => capture({ listId: appState.session.inbox_id })}
    >
      Capture a task…
    </button>
  </div>
{:else if timeline}
  <div class="planning-secondary-filters">
    <SpaceFilters
      spaces={model?.spaces || []}
      all={href({ spaces: '' })}
      link={filterSpace}
    />
    <nav class="planning-priority-filters" aria-label="Filter by priority">
      <button
        type="button"
        aria-pressed={!priorities.size}
        onclick={() => filterPriority('')}
      >
        All priorities
      </button>
      {#each priorityLabels as name, i}
        <button
          type="button"
          title={name}
          data-priority={i}
          aria-pressed={priorities.has(String(i))}
          onclick={() => filterPriority(String(i))}
        >
          P{i}
        </button>
      {/each}
    </nav>
  </div>
  <nav class="planning-tabs" aria-label="Date ranges" bind:this={rangeNav}>
    {#each ranges as [key, name]}
      <a href={href({ range: key })} aria-current={range === key ? 'page' : undefined}>
        {name}
      </a>
    {/each}
  </nav>
{/if}

{#if error}
  <p role="alert" class="planning-filter-error">
    {error} <button type="button" onclick={refresh}>Retry</button>
  </p>
{/if}
{#if actionError}<p role="alert" class="planning-filter-error">{actionError}</p>{/if}

{#if loading && !model}
  <Loading kind="rows" label={`Loading ${title.toLowerCase()}…`} />
{/if}

{#if model}
  {#if recurring}
    <section class="shared-feature-content" data-workbench-content aria-busy={loading}>
      {#if model.length}
        <ul class="recurring-series-list">
          {#each model as { series, task, writable, priority } (series.id)}
            <li>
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
                <p class="muted">
                  {describe(series.spec.rule)} · {series.state[0].toUpperCase() +
                    series.state.slice(1)} · {recurrenceDates[
                    series.spec.schedule_on ?? 'due'
                  ]}
                </p>
                <p class="muted">
                  <time datetime={series.spec.start_local}>
                    {series.spec.start_local.replace('T', ' ')}
                  </time>
                  start ·
                  {series.spec.timezone} · {series.emitted}
                  {series.emitted === 1 ? 'occurrence' : 'occurrences'}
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
                    Edit dates
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onclick={() =>
                      updateSeries(
                        series,
                        series.state === 'active' ? 'paused' : 'active',
                      )}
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
        {#if recurrenceEdit}
          {@const close = () => {
            if (!busy) recurrenceEdit = null;
          }}
          <Dialog
            title="Edit recurring dates"
            variant="task-schedule-dialog"
            onclose={close}
          >
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
            <form onkeydown={formKeys} class="entry-form" onsubmit={saveSeriesSchedule}>
              <p>{recurrenceEdit.title}</p>
              <RecurrenceScheduleField
                bind:value={recurrenceScheduleOn}
                disabled={busy}
              />
              <FormActions {busy} oncancel={close} submitLabel="Save" />
              {#if recurrenceError}<p role="alert">{recurrenceError}</p>{/if}
            </form>
          </Dialog>
        {/if}
        <p class="muted">
          Each series creates at most one outstanding occurrence. Stopping preserves its
          tasks and history.
        </p>
      {:else}
        <EmptyState
          icon="repeat"
          title="No recurring tasks yet"
          description="Open a task and choose ‘Repeat this task’ in its Planning panel."
        />
      {/if}
    </section>
  {:else if inbox}
    <section
      data-workbench-content
      aria-busy={loading || morePending}
      aria-label="Inbox tasks"
      use:rollInbox
    >
      {#each inboxRows as { entry, heading, gap } (entry.task.id)}
        {#if gap}<div class="inbox-gap" role="separator">{gap}</div>{/if}
        {#if heading}<h2 class="inbox-group-heading">{heading}</h2>{/if}
        <StreamTask {entry} inbox {rollObserver} onmove={(task) => (moving = task)}>
          {#snippet actions()}
            <div class="inbox-quick-actions">
              <PlanChoices
                choices={planChoices}
                {busy}
                onpick={(date) =>
                  perform(() =>
                    savePlacement(entry, { date, time: entry.local_time }, timezone),
                  )}
                oncustom={() => (editing = entry)}
              />
              <button type="button" onclick={() => (moving = entry.task)}>Move…</button>
              <button
                type="button"
                class="inbox-settle"
                disabled={busy}
                onclick={() => perform(() => settle(entry.task))}
              >
                Settle
              </button>
            </div>
          {/snippet}
        </StreamTask>
      {:else}
        <EmptyState
          icon="inbox"
          title="Inbox zero."
          description="Everything here is settled. Capture your next thought whenever you’re ready."
        />
      {/each}
      {#if model.next}
        {#if moreError}<p role="alert" class="planning-filter-error">{moreError}</p>{/if}
        <button
          type="button"
          class="inbox-load-more"
          data-inbox-more
          bind:this={moreButton}
          disabled={loading || morePending}
          onclick={older}
        >
          {morePending
            ? 'Loading more…'
            : moreError
              ? 'Could not load more. Try again'
              : 'Load more tasks'}
        </button>
      {/if}
    </section>
  {:else}
    <section
      data-workbench-content
      data-planning-rows
      aria-label="Planned tasks"
      aria-busy={loading}
    >
      {#if loading && loadedUrl !== url}
        <Loading kind="rows" label="Loading planned tasks…" />
      {:else if !model.entries.length}
        <EmptyState
          icon="calendar"
          title="A little breathing room."
          description="Nothing planned here yet. Enjoy the space, or capture something you want to make time for."
        >
          <button type="button" class="primary" onclick={() => capture()}>
            Add a task
          </button>
        </EmptyState>
      {:else}
        {#each timelineRows as entry (entry.task.id)}
          <StreamTask {entry} inbox={false} onmove={(task) => (moving = task)} />
        {:else}
          <EmptyState icon="flag" title="No tasks match these priorities.">
            <button type="button" class="primary" onclick={() => filterPriority('')}>
              Show all priorities
            </button>
          </EmptyState>
        {/each}
      {/if}
    </section>
  {/if}
{/if}

{#if editing}
  <DeferredForm
    load={() => import('./tasks/PlacementDialog.svelte')}
    loadingLabel="Loading planning options"
    entry={editing}
    {today}
    {timezone}
    onclose={() => (editing = null)}
  />
{/if}
{#if moving}
  <DeferredForm
    load={() => import('./tasks/MoveDialog.svelte')}
    loadingLabel="Loading move options"
    task={moving}
    onclose={() => (moving = null)}
  />
{/if}
{#if exporting}
  <Export kind="inbox" onclose={() => (exporting = false)} />
{/if}
