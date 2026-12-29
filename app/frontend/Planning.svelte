<script>
  import DeferredForm from './DeferredForm.svelte';
  import PlanChoices from './PlanChoices.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, refresh, capture, toast, navigate } from './state.svelte.js';
  import Dropdown from './Dropdown.svelte';
  import EmptyState from './EmptyState.svelte';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import SpaceFilters from './SpaceFilters.svelte';
  import StreamTask from './StreamTask.svelte';
  import { ambiguousCaptures, captureRowKey, captureRows } from './tasks/capture-rows.js';
  import { releaseCapturePayloads, trackCaptureView } from './tasks/capture-queue.js';
  import PageHeader from './PageHeader.svelte';
  import { addDays, localParts, momentDate, savePlacement } from './tasks/placement.js';
  import { taskPath } from './tasks/task-actions.js';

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
  const locales = Intl.supportedValuesOf?.('timeZone') || [];
  const dayLength = 86_400_000;
  const dayFormat = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const rangeFormat = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  let inbox = $derived(path === '/inbox');
  let prefs = $derived(appState.session.prefs);
  let params = $derived(appState.url.searchParams);
  let timezone = $derived((!inbox && params.get('tz')) || prefs.timezone);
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
      : '/timeline?' + new URLSearchParams({ range, tz: timezone, spaces }),
  );
  let title = $derived(
    inbox
      ? 'Inbox'
      : ranges.find(([key]) => key === range)?.[1] || model?.label || 'Today',
  );
  let today = $derived(inbox ? localParts(timezone).date : '');
  let model = $state(null);
  let loadedRevision = $state(0);
  let loadedUrl = $state('');
  let loading = $state(true);
  let error = $state('');
  let actionError = $state('');
  let moreError = $state('');
  let moreButton = $state();
  let morePending = $state(false);
  let busy = $state(false);
  let editing = $state(null);
  let moving = $state(null);
  let exporting = $state(false);
  let adding = $state('');
  let zoneOpen = $state(false);
  let rangeNav = $state();
  let pageCount = 1;
  let controller;

  onDestroy(
    trackCaptureView(({ payload }) =>
      inbox && !payload.tasks[0].parent_id ? loadedRevision : Infinity,
    ),
  );

  let timelineRows = $derived.by(() =>
    [...(model?.entries || [])]
      .sort(
        (a, b) =>
          (a.schedule.priority ?? 3) - (b.schedule.priority ?? 3) ||
          momentDate(a.schedule.planned).localeCompare(momentDate(b.schedule.planned)) ||
          (a.local_time || '').localeCompare(b.local_time || '') ||
          a.task.id.localeCompare(b.task.id),
      )
      .filter(
        ({ schedule }) =>
          !priorities.size || priorities.has(String(schedule.priority ?? 3)),
      ),
  );
  let done = $derived(timelineRows.filter(({ task }) => task.complete).length);
  let subtitle = $derived.by(() => {
    if (inbox) {
      if (!model) return '';
      const count = model.entries.length;
      return model.next
        ? `${count} unsettled tasks loaded`
        : count === 1
          ? '1 unsettled task'
          : `${count} unsettled tasks`;
    }
    if (model?.from && loadedUrl === url) {
      const from = new Date(model.from + 'T12:00:00Z');
      const to = new Date(model.to + 'T12:00:00Z');
      return model.from === model.to
        ? dayFormat.format(from)
        : rangeFormat.formatRange(from, to);
    }
    return '';
  });
  let inboxRows = $derived.by(() => {
    if (!inbox || !model) return [];
    const instant = Date.now();
    let priorTime;
    let priorGroup;
    const pending = captureRows(
      { parentId: null, ambiguous: model.ambiguous },
      model.entries.map(({ task }) => task),
      loadedRevision,
    )
      .toReversed()
      .map((task) => {
        const list = appState.session.lists.find(({ id }) => id === task.list_id);
        const space = appState.session.spaces.find(({ id }) => id === list?.workspace_id);
        return {
          task,
          list: list?.title,
          space: space?.title,
          schedule: task.schedule,
          tags: task.tags,
          duration_minutes: task.duration_minutes,
          created_at: Math.floor(instant / 1000),
          writable: true,
        };
      });
    return [...pending, ...model.entries].map((entry) => {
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
    ].map(([label, date]) => [
      label,
      date,
      rangeFormat.format(new Date(date + 'T12:00:00Z')),
    ]);
  });

  $effect(() => {
    const endpoint = url;
    const revision = appState.revision;
    const request = new AbortController();
    controller = request;
    untrack(() => load(endpoint, revision, request.signal));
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
    const navBounds = rangeNav.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    rangeNav.scrollLeft +=
      activeBounds.left - navBounds.left - (navBounds.width - activeBounds.width) / 2;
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

  async function load(endpoint, revision, signal) {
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
        if (inbox)
          data.ambiguous = model
            ? model.ambiguous
            : ambiguousCaptures(data.entries.map(({ task }) => task));
        model = data;
        loadedRevision = revision;
        releaseCapturePayloads();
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
</script>

<svelte:head><title>{title} · Todoer</title></svelte:head>

<PageHeader
  {title}
  icon={inbox ? 'inbox' : 'home'}
  {subtitle}
  class={inbox ? 'inbox-page-header' : 'timeline-page-header'}
>
  {#snippet actions()}
    {#if inbox}
      <button
        type="button"
        class="page-action workbench-export"
        data-export-workbench
        aria-label="Export Inbox"
        title="Export Inbox"
        onclick={() => (exporting = true)}
      >
        <Icon name="download" />
      </button>
    {:else if model?.from === model?.to && model?.from && loadedUrl === url && !spaces}
      <button
        type="button"
        class="page-action stream-add"
        aria-label={'Add task to ' + title}
        onclick={() => (adding = model.from)}
      >
        <Icon name="plus" />
        <span>Add task</span>
      </button>
    {:else}
      <a class="page-action stream-add" aria-label="Open Calendar" href="/plan">
        <Icon name="calendar" />
        <span>Calendar</span>
      </a>
    {/if}
  {/snippet}
</PageHeader>

{#if inbox}
  <div data-workbench-toolbar>
    <button
      type="button"
      class="inbox-capture"
      onclick={() => capture({ listId: appState.session.inbox_id })}
    >
      <span class="inbox-capture-icon"><Icon name="plus" size={18} /></span>
      <span>Capture a task…</span>
      <kbd aria-hidden="true">Q</kbd>
    </button>
  </div>
{:else}
  <div class="stream-controls">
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
      <Dropdown
        class="planning-zone"
        bind:open={zoneOpen}
        summary={{ class: 'planning-timezone', title: 'Temporarily change timezone' }}
      >
        {#snippet trigger()}
          <Icon name="clock" size={15} />
          <span>
            {calendarZone}{calendarZone !== prefs.timezone ? ' · temporary' : ''}
          </span>
          <Icon name="chevron-down" size={13} />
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
    </div>
    <div role="navigation" aria-label="Planning">
      <nav class="planning-tabs" aria-label="Date ranges" bind:this={rangeNav}>
        {#each ranges as [key, name]}
          <a
            href={href({ range: key })}
            aria-current={range === key ? 'page' : undefined}
          >
            {name}
          </a>
        {/each}
      </nav>
    </div>
  </div>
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
  {#if inbox}
    <section
      data-workbench-content
      aria-busy={loading || morePending}
      aria-label="Inbox tasks"
      use:rollInbox
    >
      {#each inboxRows as { entry, heading, gap } (captureRowKey(entry.task, model.ambiguous))}
        {#if gap}<div class="inbox-gap" role="separator">{gap}</div>{/if}
        {#if heading}<h2 class="inbox-group-heading">{heading}</h2>{/if}
        <StreamTask {entry} inbox {rollObserver} onmove={(task) => (moving = task)}>
          {#snippet actions(pending)}
            <div class="inbox-quick-actions" inert={!!pending}>
              <PlanChoices
                choices={planChoices}
                {busy}
                onpick={(date) =>
                  perform(() =>
                    savePlacement(entry, { date, time: entry.local_time }, timezone),
                  )}
                oncustom={() => (editing = entry)}
              />
              <button type="button" onclick={() => (moving = entry.task)}>
                <Icon name="move" size={15} /> Move…
              </button>
              <button
                type="button"
                class="inbox-settle"
                disabled={busy}
                onclick={() => perform(() => settle(entry.task))}
              >
                <Icon name="archive-box" size={15} /> Settle
              </button>
            </div>
          {/snippet}
        </StreamTask>
      {:else}
        <EmptyState
          icon="inbox"
          title="Inbox zero."
          description="New captures appear here until you settle them."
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
          title={spaces
            ? 'No planned tasks in these spaces'
            : 'No planned tasks for this range'}
        >
          <div class="page-actions justify-center">
            {#if spaces}
              <a class="page-action" href={href({ spaces: '' })}>Show all spaces</a>
            {:else if model.from === model.to}
              <button
                type="button"
                class="page-action planning-empty-add"
                onclick={() => (adding = model.from)}
              >
                <Icon name="plus" size={18} /> Add a task
              </button>
            {:else}
              <a class="page-action" href="/plan">Open Calendar</a>
            {/if}
          </div>
        </EmptyState>
      {:else}
        {#if timelineRows.length}
          <div class="stream-progress">
            <span>{done} of {timelineRows.length} complete</span>
            <progress value={done} max={timelineRows.length} aria-label="Tasks complete"
            ></progress>
          </div>
        {/if}
        <div class="timeline-task-list">
          {#each timelineRows as entry (entry.task.id)}
            <StreamTask
              {entry}
              inbox={false}
              singleDay={model.from === model.to}
              onmove={(task) => (moving = task)}
            />
          {:else}
            <EmptyState icon="flag" title="No tasks match these priorities.">
              <button type="button" class="primary" onclick={() => filterPriority('')}>
                Show all priorities
              </button>
            </EmptyState>
          {/each}
        </div>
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
  <DeferredForm
    load={() => import('./organization/Export.svelte')}
    loadingLabel="Loading export formats"
    kind="inbox"
    onclose={() => (exporting = false)}
  />
{/if}

{#if adding}
  <DeferredForm
    load={() => import('./calendar/AddPlannedTask.svelte')}
    loadingLabel="Loading task form"
    date={adding}
    timezone={calendarZone}
    onclose={() => (adding = '')}
  />
{/if}
