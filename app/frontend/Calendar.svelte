<script>
  import DeferredForm from './DeferredForm.svelte';
  import { onMount, untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, navigate, refresh, toast } from './state.svelte.js';
  import PageHeader from './PageHeader.svelte';
  import Dropdown from './Dropdown.svelte';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import { addDays, localParts, savePlacement } from './tasks/placement.js';
  import { priorityNames } from './tasks/task-actions.js';
  import CalendarEvent from './calendar/CalendarEvent.svelte';
  import {
    calendarDates,
    dateLabel,
    dateRange,
    dayLabel,
    dayNumber,
    daySpan,
    shiftMonth,
    validDate,
    views,
  } from './calendar/dates.js';
  import {
    eventLanes,
    hourHeight,
    hours,
    minutesOf,
    pixelsAt,
    timeLabel,
  } from './calendar/layout.js';

  let { path } = $props();
  let now = $state(new Date());
  let timezone = $derived(appState.session.prefs.timezone || 'UTC');
  let clock = $derived(localParts(timezone, now));
  let today = $derived(clock.date);
  let weekStart = $derived(appState.session.prefs.week_start || 1);
  let query = $derived(appState.url.searchParams);
  let view = $derived(
    views.some(([value]) => value === query.get('view')) ? query.get('view') : 'week',
  );
  let anchor = $derived(validDate(query.get('date')) ? query.get('date') : today);
  let range = $derived(dateRange(view, anchor, weekStart, query));
  let dates = $derived(calendarDates(view, range, weekStart));
  let endpoint = $derived(`/plan?from=${dates[0]}&to=${dates.at(-1)}`);
  const primaryViews = views.slice(0, 4);
  const moreViews = views.slice(4);
  let other = $derived(moreViews.find(([value]) => value === view)?.[1]);
  let useCustomRange = $derived(view === 'custom');
  let priority = $state('');
  let showCompleted = $state(true);
  let exporting = $state(false);
  let editing = $state(null);
  let moving = $state(null);
  let adding = $state(null);
  let dragged = $state(null);
  let dropTarget = $state(null);
  let saving = $state(false);
  let loading = $state(true);
  let error = $state('');
  let rangeError = $state('');
  let snapshot = $state(null);
  let visible = $derived(snapshot?.source === endpoint);
  let entries = $derived(visible ? snapshot.entries : []);
  let inRange = $derived(
    entries.filter(
      ({ schedule }) =>
        schedule.planned?.date >= range.from && schedule.planned?.date <= range.to,
    ),
  );
  let done = $derived(inRange.filter(({ task }) => task.complete).length);
  let total = $derived(inRange.length);
  let filtered = $derived(priority !== '' || !showCompleted);
  let collapsed = $state(false);
  const month = new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
  });
  let caption = $derived(
    month.formatRange(new Date(range.from + 'T12:00Z'), new Date(range.to + 'T12:00Z')),
  );
  let addDate = $derived(
    anchor >= range.from && anchor <= range.to ? anchor : range.from,
  );
  let groups = $derived.by(() => {
    const result = new Map();
    for (const entry of entries) {
      if (
        (!showCompleted && entry.task.complete) ||
        (priority !== '' && String(entry.schedule.priority ?? 3) !== priority)
      )
        continue;
      const date = entry.schedule.planned?.date;
      if (!result.has(date)) result.set(date, []);
      result.get(date).push(entry);
    }
    for (const group of result.values()) {
      group.sort(
        (a, b) =>
          (a.local_time || '').localeCompare(b.local_time || '') ||
          (a.schedule.priority ?? 3) - (b.schedule.priority ?? 3),
      );
    }
    return result;
  });

  onMount(() => {
    const timer = setInterval(() => (now = new Date()), 30000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const source = endpoint;
    appState.revision;
    const controller = new AbortController();
    untrack(() => load(source, controller.signal));
    return () => controller.abort();
  });

  async function load(source, signal) {
    loading = true;
    error = '';
    try {
      const model = await api(source, 'GET', undefined, {}, signal);
      if (!signal.aborted) snapshot = { source, entries: model.entries };
    } catch (failure) {
      if (!signal.aborted) error = failure.message;
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  function update(nextView, date, custom = {}) {
    rangeError = '';
    const values = new URLSearchParams({ view: nextView, date });
    if (nextView === 'custom') {
      const { from, to } = dateRange('custom', date, weekStart, query);
      values.set('from', custom.from || from);
      values.set('to', custom.to || to);
    }
    navigate(`${path}?${values}`);
  }

  function shift(direction) {
    if (view === 'month') update(view, shiftMonth(anchor, direction));
    else if (useCustomRange) {
      const delta = direction * (daySpan(range.from, range.to) + 1);
      const from = addDays(range.from, delta);
      update(view, from, { from, to: addDays(range.to, delta) });
    } else update(view, addDays(anchor, direction * (view === 'day' ? 1 : 7)));
  }

  function goToday() {
    if (!useCustomRange) update(view, today);
    else
      update(view, today, {
        from: today,
        to: addDays(today, daySpan(range.from, range.to)),
      });
  }

  function applyCustom(event) {
    event.preventDefault();
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget));
    const span = daySpan(from, to);
    if (!(span >= 0 && span <= 366)) {
      rangeError =
        'Choose an end date on or after the start date and a range of up to one year.';
      return;
    }
    update('custom', from, { from, to });
  }

  function startScroll(node) {
    // Make the office hours visible while leaving early appointments within reach.
    const first = Math.min(
      8 * 60,
      ...entries
        .filter((entry) => entry.local_time)
        .map((entry) => minutesOf(entry.local_time)),
    );
    node.scrollTop = Math.max(0, Math.floor(first / 60) * hourHeight - 12);
    const selected =
      node.querySelector('.calendar-day-heading[aria-current]') ||
      node.querySelector('.calendar-day-heading.is-today');
    if (selected && node.scrollWidth > node.clientWidth) {
      const bounds = selected.getBoundingClientRect();
      const gutter = node.querySelector('.calendar-corner').offsetWidth;
      const columns = Math.floor((node.clientWidth - gutter) / bounds.width);
      node.scrollLeft =
        bounds.left -
        node.getBoundingClientRect().left -
        node.clientLeft -
        gutter -
        Math.floor((columns - 1) / 2) * bounds.width;
    }
  }

  function dragStart(event, entry) {
    if (saving) {
      event.preventDefault();
      return;
    }
    dragged = entry;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', entry.task.title);
  }

  function clearDrag() {
    dragged = null;
    dropTarget = null;
  }

  function dragLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) dropTarget = null;
  }

  function dropTime(event) {
    const { top } = event.currentTarget.getBoundingClientRect();
    return timeLabel(
      Math.min(
        1425,
        Math.max(0, 15 * Math.floor((event.clientY - top) / (hourHeight / 4))),
      ),
    );
  }

  function dragOver(event, date, time) {
    if (!dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    dropTarget = { date, time };
  }

  async function drop(event, date, time) {
    if (!dragged) return;
    event.preventDefault();
    const entry = dragged;
    clearDrag();
    if (entry.schedule.planned?.date === date && (entry.local_time || null) === time)
      return;
    saving = true;
    try {
      await savePlacement(entry, { date, time }, timezone);
    } catch (failure) {
      if (failure.status === 409) refresh();
      toast(failure.message);
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head><title>Plan · Todoer</title></svelte:head>
<PageHeader title="Plan" icon="calendar" subtitle={caption} class="calendar-welcome">
  {#snippet actions()}
    <Dropdown
      class="calendar-filters"
      summary={{
        class: 'page-action' + (filtered ? ' filtered' : ''),
        'aria-label': 'Calendar filters',
        title: 'Calendar filters',
      }}
    >
      {#snippet trigger()}<Icon name="adjustments" size={18} />{/snippet}
      <div class="calendar-filter-options">
        <label class="field">
          Priority <select bind:value={priority}>
            <option value="">All priorities</option>
            {#each priorityNames as name, rank (name)}<option value={String(rank)}>
                P{rank} · {name}
              </option>{/each}
          </select>
        </label>
        <label>
          <input type="checkbox" class="toggle" bind:checked={showCompleted} /> Show completed
        </label>
      </div>
    </Dropdown>
    <button
      type="button"
      class="page-action"
      aria-label="Export Plan"
      title="Export plan"
      onclick={() => (exporting = true)}
    >
      <Icon name="download" size={18} />
    </button>
    <button
      type="button"
      class="primary plan-new"
      aria-label="Add planned task"
      title={'Add to ' + dayLabel(addDate)}
      onclick={() => (adding = { date: addDate, time: '' })}
    >
      <Icon name="plus" size={18} /><span>Add task</span>
    </button>
  {/snippet}
</PageHeader>
<div class="calendar-controls" data-workbench-toolbar>
  <div class="calendar-navigation" aria-label="Calendar controls" role="group">
    <div class="calendar-step">
      <button type="button" aria-label="Previous" onclick={() => shift(-1)}>
        <Icon name="back" size={17} />
      </button>
      <button type="button" onclick={goToday}>Today</button>
      <button type="button" aria-label="Next" onclick={() => shift(1)}>
        <Icon name="back" class="next-arrow" size={17} />
      </button>
    </div>
    {#if !useCustomRange}
      <input
        type="date"
        aria-label="Go to date"
        value={anchor}
        onchange={(event) =>
          validDate(event.currentTarget.value) && update(view, event.currentTarget.value)}
      />
    {/if}
  </div>
  <div class="calendar-views" role="group" aria-label="Calendar view">
    {#each primaryViews as [value, name] (value)}
      <button
        type="button"
        aria-pressed={view === value}
        onclick={() => update(value, anchor)}
      >
        {name}
      </button>
    {/each}
    <Dropdown
      class="calendar-other"
      summary={{
        'aria-label': 'More calendar views',
        class: other ? 'selected' : '',
      }}
    >
      {#snippet trigger()}
        <span>{other || 'More'}</span><Icon name="chevron-down" size={15} />
      {/snippet}
      {#snippet children(close)}
        <div>
          {#each moreViews as [value, name] (value)}
            <button
              type="button"
              aria-pressed={view === value}
              onclick={() => {
                close();
                update(value, anchor);
              }}
            >
              {name}
            </button>
          {/each}
        </div>
      {/snippet}
    </Dropdown>
  </div>
  {#if useCustomRange}
    {#key `${range.from}/${range.to}`}
      <form class="calendar-range-form" onsubmit={applyCustom}>
        <label class="field">
          From<input
            type="date"
            name="from"
            aria-label="Start date"
            value={range.from}
            required
          />
        </label>
        <label class="field">
          Through<input
            type="date"
            name="to"
            aria-label="End date"
            value={range.to}
            required
          />
        </label>
        <button type="submit" class="secondary">Apply</button>
      </form>
    {/key}
  {/if}
</div>
<div class="calendar-progress">
  {#if visible}
    <progress value={done} max={total || 1} aria-label="Plan completion"></progress>
    <span>{total ? done + ' of ' + total + ' complete' : 'No tasks planned'}</span>
  {/if}
  {#if filtered}
    <button
      type="button"
      aria-label="Clear calendar filters"
      onclick={() => {
        priority = '';
        showCompleted = true;
      }}
    >
      {[priority !== '' && 'P' + priority, !showCompleted && 'Open']
        .filter(Boolean)
        .join(' · ')}<Icon name="close" size={14} />
    </button>
  {/if}
  <span class="calendar-zone">{timezone}</span>
</div>
{#if error}<p role="alert">
    {error} <button type="button" onclick={refresh}>Retry</button>
  </p>{/if}
{#if rangeError}<p role="alert">{rangeError}</p>{/if}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (leaving the board only clears drag feedback) -->
<section
  data-workbench-content
  class="calendar-board"
  aria-label="Plan calendar"
  aria-busy={loading}
  ondragleave={dragLeave}
>
  {#if visible}
    {#key view + endpoint}
      {#if view === 'agenda'}
        <div class="calendar-agenda">
          {#each dates as date (date)}
            <!-- svelte-ignore a11y_no_static_element_interactions (the task menu also offers date selection) -->
            <section
              class:is-today={date === today}
              class:drop-target={dropTarget?.date === date}
              data-calendar-date={date}
              ondragover={(event) => dragOver(event, date, dragged?.local_time || null)}
              ondrop={(event) => drop(event, date, dragged?.local_time || null)}
            >
              <header>
                <button
                  type="button"
                  onclick={() => update('day', date)}
                  aria-current={date === today ? 'date' : undefined}
                >
                  {dayLabel(date)}
                </button>
              </header>
              <div>
                {#each groups.get(date) || [] as entry (entry.task.id)}
                  <CalendarEvent
                    {entry}
                    agenda
                    onplan={(entry) => (editing = entry)}
                    onmove={(task) => (moving = task)}
                    ondragstart={dragStart}
                    ondragend={clearDrag}
                  />
                {/each}
                {@render addButton(date)}
              </div>
            </section>
          {/each}
        </div>
      {:else if view === 'month'}
        <div class="calendar-month-board">
          {#each dates.slice(0, 7) as date (date)}
            <div class="calendar-month-weekday">
              {dateLabel(date, { weekday: 'short' })}
            </div>
          {/each}
          {#each dates as date (date)}
            {@const cards = groups.get(date) || []}
            <!-- svelte-ignore a11y_no_static_element_interactions (the planning button offers an equivalent action) -->
            <div
              class="calendar-month-day"
              class:outside-month={date < range.from || date > range.to}
              class:is-today={date === today}
              class:drop-target={dropTarget?.date === date}
              data-calendar-date={date}
              ondragover={(event) => dragOver(event, date, dragged?.local_time || null)}
              ondrop={(event) => drop(event, date, dragged?.local_time || null)}
            >
              <button
                type="button"
                class="calendar-month-date"
                aria-label={dayLabel(date)}
                aria-describedby={cards.length ? 'month-count-' + date : undefined}
                aria-current={date === today ? 'date' : undefined}
                onclick={() => update('day', date)}
              >
                <span>{dayNumber(date)}</span>
                {#if cards.length}<span
                    class="calendar-month-count"
                    id={'month-count-' + date}
                  >
                    {cards.length}<span class="sr-only">
                      {cards.length === 1 ? ' task' : ' tasks'}
                    </span>
                  </span>{/if}
              </button>
              {#each cards.slice(0, 3) as entry (entry.task.id)}
                <CalendarEvent
                  {entry}
                  month
                  onplan={(entry) => (editing = entry)}
                  onmove={(task) => (moving = task)}
                  ondragstart={dragStart}
                  ondragend={clearDrag}
                />
              {/each}
              {#if cards.length > 3}<button
                  type="button"
                  class="calendar-more"
                  onclick={() => update('day', date)}
                >
                  +{cards.length - 3} more
                </button>{/if}
              {@render addButton(date)}
            </div>
          {/each}
        </div>
      {:else}
        <div class="calendar-shell" use:startScroll>
          <div
            class="calendar-time-board"
            class:collapsed
            style:--calendar-days={dates.length}
          >
            <div class="calendar-corner" title={timezone}>
              <Icon name="clock" size={16} />
            </div>
            {#each dates as date (date)}
              <div
                class="calendar-day-heading"
                aria-current={date === anchor ? 'true' : undefined}
                class:is-today={date === today}
              >
                <span>{dateLabel(date, { weekday: 'short' })}</span>
                <button
                  type="button"
                  aria-label={dayLabel(date)}
                  aria-current={date === today ? 'date' : undefined}
                  onclick={() => update('day', date)}
                >
                  {dayNumber(date)}
                </button>
              </div>
            {/each}
            <button
              class="calendar-all-day-label"
              type="button"
              aria-expanded={!collapsed}
              onclick={() => (collapsed = !collapsed)}
            >
              All day<Icon name="chevron-down" size={14} />
            </button>
            {#each dates as date (date)}
              <!-- svelte-ignore a11y_no_static_element_interactions (the planning button offers an equivalent action) -->
              <div
                class="calendar-all-day"
                class:drop-target={dropTarget?.date === date && !dropTarget?.time}
                data-calendar-date={date}
                ondragover={(event) => dragOver(event, date, null)}
                ondrop={(event) => drop(event, date, null)}
              >
                <div class="calendar-all-day-events" hidden={collapsed}>
                  {#each (groups.get(date) || []).filter((entry) => !entry.local_time) as entry (entry.task.id)}
                    <CalendarEvent
                      {entry}
                      onplan={(entry) => (editing = entry)}
                      onmove={(task) => (moving = task)}
                      ondragstart={dragStart}
                      ondragend={clearDrag}
                    />
                  {/each}
                </div>
                {@render addButton(date)}
              </div>
            {/each}
            <div class="calendar-hours">
              {#each hours as minutes (minutes)}
                <span style:top={`${pixelsAt(minutes)}px`}>{timeLabel(minutes)}</span>
              {/each}
            </div>
            {#each dates as date (date)}
              {@const lanes = eventLanes(
                (groups.get(date) || []).filter((entry) => entry.local_time),
              )}
              <!-- svelte-ignore a11y_no_static_element_interactions (the planning button offers an equivalent action) -->
              <div
                class="calendar-day-track"
                class:is-today={date === today}
                data-calendar-date={date}
                ondragover={(event) => dragOver(event, date, dragged && dropTime(event))}
                ondrop={(event) => drop(event, date, dragged && dropTime(event))}
              >
                {#each hours as minutes (minutes)}
                  {@const time = timeLabel(minutes)}
                  <button
                    type="button"
                    class="calendar-hour-slot"
                    aria-label={`Add task on ${dayLabel(date)} at ${time}`}
                    onclick={() => (adding = { date, time })}
                  ></button>
                {/each}
                {#each lanes as layout (layout.entry.task.id)}
                  <CalendarEvent
                    entry={layout.entry}
                    {layout}
                    onplan={(entry) => (editing = entry)}
                    onmove={(task) => (moving = task)}
                    ondragstart={dragStart}
                    ondragend={clearDrag}
                  />
                {/each}
                {#if dropTarget?.date === date && dropTarget.time}
                  <div
                    class="calendar-drop-time"
                    style:top={`${pixelsAt(minutesOf(dropTarget.time))}px`}
                  >
                    {dropTarget.time}
                  </div>
                {/if}
                {#if date === today}<div
                    class="calendar-now"
                    style:top={`${pixelsAt(minutesOf(clock.time))}px`}
                    role="img"
                    aria-label={`Current time ${clock.time}`}
                  ></div>{/if}
              </div>
            {/each}
          </div>
        </div>
      {/if}
    {/key}
  {:else if loading}
    <Loading kind={view === 'agenda' ? 'rows' : 'calendar'} label="Loading calendar…" />
  {/if}
</section>

{#snippet addButton(date)}
  <button
    type="button"
    class="calendar-add"
    aria-label={`Add task on ${dayLabel(date)}`}
    onclick={() => (adding = { date, time: '' })}
  >
    <Icon name="plus" size={16} />
  </button>
{/snippet}

{#if editing}
  <DeferredForm
    load={() => import('./tasks/PlacementDialog.svelte')}
    loadingLabel="Loading planning options"
    entry={editing}
    {today}
    {timezone}
    showPriority
    onclose={() => (editing = null)}
  />
{/if}
{#if moving}
  <DeferredForm
    load={() => import('./tasks/MoveDialog.svelte')}
    loadingLabel="Loading move options"
    task={moving}
    onclose={() => (moving = null)}
    onmoved={() => {
      moving = null;
      refresh();
    }}
  />
{/if}
{#if adding}
  <DeferredForm
    load={() => import('./calendar/AddPlannedTask.svelte')}
    loadingLabel="Loading new task"
    date={adding.date}
    initialTime={adding.time}
    {timezone}
    onclose={() => (adding = null)}
  />
{/if}
{#if exporting}
  <DeferredForm
    load={() => import('./organization/Export.svelte')}
    loadingLabel="Loading export formats"
    kind="plan"
    {range}
    onclose={() => (exporting = false)}
  />
{/if}
