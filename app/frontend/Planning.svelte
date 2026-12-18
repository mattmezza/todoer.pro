<script>
  import { untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, refresh, capture, toast, navigate } from './state.svelte.js';
  import { writableList, priorityNames } from './tasks/task-actions.js';
  import { captureToday } from '../assets/capture-dates.mjs';
  import TaskRow from './tasks/TaskRow.svelte';
  import Icon from './Icon.svelte';
  import Dialog from './Dialog.svelte';

  let { path } = $props();
  const tabs = [
    ['past', 'Past'],
    ['previous', 'Prev week'],
    ['week', 'This week'],
    ['wtn', 'Week so far'],
    ['yesterday', 'Yesterday'],
    ['today', 'Today'],
    ['tomorrow', 'Tomorrow'],
    ['wte', 'Rest of week'],
    ['next', 'Next week'],
    ['upcoming', 'Upcoming'],
  ];
  let inbox = $derived(path === '/inbox'),
    plan = $derived(path === '/plan'),
    recurring = $derived(path === '/recurring');
  let timeline = $derived(!inbox && !plan && !recurring);
  let prefs = $derived(appState.session.prefs);
  let params = $derived(appState.url.searchParams);
  let timezone = $derived(params.get('tz') || prefs.timezone);
  let today = $derived.by(() => {
    try {
      return iso(captureToday(timezone));
    } catch {
      return iso(new Date());
    }
  });
  let focus = $derived(params.get('date') || today);
  let range = $derived(
    params.get('range') || (path === '/upcoming' ? 'upcoming' : 'today'),
  );
  let spaces = $derived(params.get('spaces') || '');
  let priority = $state('');
  let view = $derived({ day: 'Day', month: 'Month' }[params.get('view')] || 'Week');
  let dragged = $state(null);
  let overDate = $state('');
  function drop(event, date) {
    if (!dragged) return;
    event.preventDefault();
    if (dragged.schedule.planned?.date !== date) quick(dragged, date);
    dragged = null;
    overDate = '';
  }
  let completed = $state(false);
  let busy = $state(false),
    loading = $state(true),
    error = $state(''),
    model = $state(null),
    moving = $state(null);
  let edit = $state(null),
    exporting = $state(false);
  let days = $derived(calendarDays(focus, view, prefs.week_start));
  let url = $derived(
    inbox
      ? '/inbox?limit=40'
      : plan
        ? '/plan?from=' + days[0] + '&to=' + days.at(-1)
        : recurring
          ? '/recurring'
          : '/timeline?' + new URLSearchParams({ range, tz: timezone, spaces }),
  );
  let title = $derived(
    inbox ? 'Inbox' : plan ? 'Plan' : recurring ? 'Recurring' : model?.label || 'Today',
  );
  let entries = $derived(
    (model?.entries || []).filter(
      (e) =>
        (priority === '' || String(e.schedule.priority ?? 3) === priority) &&
        (inbox || completed || !e.task.complete),
    ),
  );
  let groups = $derived.by(() => {
    const grouped = new Map();
    if (plan) for (const date of days) grouped.set(date, []);
    for (const entry of entries) {
      const key = inbox
        ? iso(captureToday(prefs.timezone, new Date(entry.created_at * 1000)))
        : entry.schedule.planned?.date;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(entry);
    }
    return [...grouped]
      .sort(([a], [b]) => (inbox ? -1 : 1) * a.localeCompare(b))
      .map(([date, rows]) => [
        date,
        inbox
          ? rows
          : rows.sort(
              (a, b) =>
                (a.local_time || '').localeCompare(b.local_time || '') ||
                (a.schedule.priority ?? 3) - (b.schedule.priority ?? 3),
            ),
      ]);
  });
  let pageCount = 1;
  $effect(() => {
    const endpoint = url;
    appState.revision;
    const controller = new AbortController();
    untrack(() => load(endpoint, controller.signal));
    return () => controller.abort();
  });
  async function load(endpoint, signal) {
    error = '';
    loading = true;
    try {
      const data = await api(endpoint, 'GET', undefined, {}, signal);
      if (inbox)
        for (let i = 1; i < pageCount && data.next; i++) {
          const next = await api(
            endpoint + '&before=' + encodeURIComponent(data.next),
            'GET',
            undefined,
            {},
            signal,
          );
          data.entries.push(...next.entries);
          data.next = next.next;
        }
      if (!signal.aborted) model = data;
    } catch (e) {
      if (!signal.aborted) error = e.message;
    } finally {
      if (!signal.aborted) loading = false;
    }
  }
  async function older() {
    if (loading || !model.next) return;
    loading = true;
    const current = model;
    try {
      const data = await api(url + '&before=' + encodeURIComponent(current.next));
      if (current === model) {
        current.entries.push(...data.entries);
        current.next = data.next;
        pageCount++;
      }
    } catch (e) {
      error = e.message;
    } finally {
      loading = false;
    }
  }
  function iso(d) {
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-');
  }
  function add(date, n) {
    const d = new Date(date + 'T12:00');
    d.setDate(d.getDate() + n);
    return iso(d);
  }
  function calendarDays(date, mode, start) {
    let d = new Date(date + 'T12:00');
    if (isNaN(+d)) d = new Date();
    if (mode === 'Month') d.setDate(1);
    if (mode === 'Week') d.setDate(d.getDate() - ((d.getDay() + 7 - start) % 7));
    const length =
      mode === 'Month'
        ? new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
        : mode === 'Week'
          ? 7
          : 1;
    return Array.from({ length }, (_, i) => add(iso(d), i));
  }
  function label(date) {
    if (date === today) return 'Today';
    if (date === add(today, -1)) return 'Yesterday';
    if (date === add(today, 1)) return 'Tomorrow';
    return new Date(date + 'T12:00').toLocaleDateString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: date.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined,
    });
  }
  function href(values) {
    const query = new URLSearchParams(params);
    query.delete('task');
    for (const [name, value] of Object.entries(values))
      if (value) query.set(name, value);
      else query.delete(name);
    return path + '?' + query;
  }
  function shift(n) {
    const date = new Date(days[0] + 'T12:00');
    if (view === 'Month') date.setMonth(date.getMonth() + n);
    else date.setDate(date.getDate() + n * days.length);
    navigate(href({ date: iso(date) }));
  }
  function filterSpace(id) {
    const selected = new Set(model.spaces.filter((s) => s.selected).map((s) => s.id));
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    return href({ spaces: [...selected].join(',') });
  }
  async function action(run) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await run();
      refresh();
    } catch (e) {
      error = e.message;
      if (edit) edit.error = e.message;
    } finally {
      busy = false;
    }
  }
  async function settle(task, settled = true) {
    await api('/tasks/' + task.id + '/inbox', 'PUT', { settled });
    if (settled)
      toast('Settled · ' + task.title, () => action(() => settle(task, false)));
  }
  function positionChoices(event) {
    const menu = event.currentTarget;
    if (!menu.open) return;
    const choices = menu.querySelector('.inbox-plan-choices');
    const bounds = menu.getBoundingClientRect();
    const nav = document.querySelector('.reference-mobile-bar')?.getBoundingClientRect();
    const bottom = nav?.height && nav.top > 0 ? nav.top : innerHeight;
    const below = bottom - bounds.bottom - 6;
    const above = bounds.top - 6;
    const flip = below < choices.scrollHeight && above > below;
    choices.classList.toggle('is-above', flip);
    choices.classList.toggle('align-left', bounds.right < choices.offsetWidth + 8);
  }
  function planTask(entry, date) {
    edit = {
      entry,
      date: date || entry.schedule.planned?.date || today,
      time: entry.local_time || '',
      minutes: entry.duration_minutes ?? null,
      priority: entry.schedule.priority ?? 3,
    };
  }
  async function place(entry, date, time, minutes, rank) {
    const path = '/tasks/' + entry.task.id + '/placement';
    const previous = {
      date: entry.schedule.planned?.date || null,
      time: entry.local_time || null,
      timezone: prefs.timezone,
      priority: entry.schedule.priority,
      duration_minutes: entry.duration_minutes ?? null,
    };
    const result = await api(path, 'PUT', {
      revision: entry.task.revision,
      date: date || null,
      time: date ? time || null : null,
      timezone: prefs.timezone,
      priority: rank,
      duration_minutes: minutes,
    });
    edit = null;
    toast(date ? 'Planned for ' + label(date) : 'Removed from plan', async () => {
      await api(path, 'PUT', { ...previous, revision: result.task_revision });
      refresh();
    });
  }
  function quick(entry, date) {
    return action(() =>
      place(
        entry,
        date,
        entry.local_time,
        entry.duration_minutes,
        entry.schedule.priority,
      ),
    );
  }
  async function updateSeries(series, next) {
    const { confirmAction } = await import('./tasks/confirmation.svelte.js');
    if (
      next === 'stopped' &&
      !(await confirmAction('Stop this recurring series?', {
        acceptLabel: 'Stop series',
      }))
    )
      return;
    await action(() =>
      api('/series/' + series.id + '/state', 'POST', {
        revision: series.revision,
        state: next,
      }),
    );
  }
  function describe(rule) {
    if (rule.kind === 'daily')
      return rule.interval_days === 1
        ? 'Every day'
        : 'Every ' + rule.interval_days + ' days';
    if (rule.kind === 'completion_relative') return rule.days + ' days after completion';
    return rule.days
      .map((n) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1])
      .join(', ');
  }
</script>

<svelte:head><title>{title} · Todoer</title></svelte:head>
<header data-workbench-toolbar class="workbench-heading planning-welcome">
  <div>
    <h1>{title}</h1>
    {#if inbox}<p class="planning-intro">
        A place for new tasks. Give each one your attention, then settle it.
      </p>
    {:else if plan}<p class="planning-intro">Make room for the things that matter.</p>
    {:else if timeline}
      <details class="planning-zone">
        <summary>{timezone}</summary>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            navigate(href({ tz: e.currentTarget.elements.tz.value }));
          }}
        >
          <label>Time zone<input name="tz" value={timezone} required /></label><button>
            Apply
          </button><a href={href({ tz: '' })}>Reset</a>
        </form>
      </details>
    {/if}
  </div>
  {#if inbox || plan}<button
      class="workbench-export"
      aria-label={'Export ' + title}
      onclick={() => (exporting = true)}
    >
      <Icon name="download" />
    </button>{/if}
</header>
{#if inbox}
  <button
    class="inbox-capture"
    onclick={() => capture({ listId: appState.session.inbox_id })}
  >
    <Icon name="plus" />Capture a task…
  </button>
{:else if plan}
  <div class="spa-filters">
    {#each ['Day', 'Week', 'Month'] as mode}<button
        aria-pressed={view === mode}
        onclick={() => navigate(href({ view: mode.toLowerCase() }))}
      >
        {mode}
      </button>{/each}
    <button aria-label="Previous" onclick={() => shift(-1)}>‹</button>
    <button onclick={() => navigate(href({ date: today }))}>Today</button>
    <button aria-label="Next" onclick={() => shift(1)}>›</button>
    <input
      aria-label="Choose date"
      type="date"
      value={focus}
      onchange={(e) => navigate(href({ date: e.target.value }))}
    />
  </div>
{/if}
{#if timeline || plan}
  <div class="spa-filters">
    {#if timeline && model?.spaces.length}
      <a class:active={!spaces} href={href({ spaces: '' })}>All spaces</a>
      {#each model.spaces as item}<a
          class:active={item.selected}
          href={filterSpace(item.id)}
        >
          @{item.title}
        </a>{/each}
    {/if}
    <label>
      Priority <select bind:value={priority}>
        <option value="">All priorities</option>{#each priorityNames as name, i}<option
            value={String(i)}
          >
            P{i} · {name}
          </option>{/each}
      </select>
    </label>
    <label><input type="checkbox" bind:checked={completed} /> Show completed</label>
    <button onclick={() => capture()}><Icon name="plus" /> Add task</button>
  </div>
  {#if timeline}<nav class="planning-tabs" aria-label="Date ranges">
      {#each tabs as [key, name]}<a
          href={href({ range: key })}
          aria-current={range === key ? 'page' : undefined}
        >
          {name}
        </a>{/each}
    </nav>{/if}
{/if}
{#if error}<p role="alert">{error} <button onclick={refresh}>Retry</button></p>{/if}
{#if loading && !model}<p role="status">
    <span class="loading-spinner"></span> Loading…
  </p>{/if}
{#if model}
  {#if recurring}
    {#each model as { series, task, writable } (series.id)}
      <article class="spa-line">
        <div>
          <a href={'/tasks/' + task.id}>{task.title}</a>
          <p class="muted">
            {describe(series.spec.rule)} · {series.spec.timezone} · {series.state}
          </p>
        </div>
        {#if writable && series.state !== 'stopped'}
          <button
            disabled={busy}
            onclick={() =>
              updateSeries(series, series.state === 'active' ? 'paused' : 'active')}
          >
            {series.state === 'active' ? 'Pause' : 'Resume'}
          </button>
          <button disabled={busy} onclick={() => updateSeries(series, 'stopped')}>
            Stop
          </button>
        {/if}
      </article>
    {:else}<p class="muted">No recurring tasks yet.</p>{/each}
  {:else}
    <section
      data-workbench-content
      class:spa-calendar={plan && view === 'Month'}
      aria-busy={loading}
    >
      {#each groups as [date, rows] (date)}
        <!-- svelte-ignore a11y_no_static_element_interactions (every row has a keyboard-accessible Plan button) -->
        <section
          class="spa-date"
          class:drop-date={overDate === date}
          ondragover={(e) => {
            if (dragged) {
              e.preventDefault();
              overDate = date;
            }
          }}
          ondrop={(e) => drop(e, date)}
        >
          <h2 class="inbox-group-heading">
            {label(date)}{#if plan}
              · {date}{/if}
          </h2>
          {#each rows as entry (entry.task.id)}
            {@const task = entry.task}
            {@const canWrite =
              entry.writable ?? writableList(appState.session, task.list_id)}
            <div class="spa-entry" data-task-id={task.id}>
              <TaskRow
                {entry}
                {task}
                {canWrite}
                draggable={plan}
                ondragstart={(e) => {
                  dragged = entry;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', task.title);
                }}
                ondragend={() => {
                  dragged = null;
                  overDate = '';
                }}
                onmove={(task) => (moving = task)}
              />
              {#if canWrite}
                <div class="spa-actions">
                  {#if entry.local_time}<span class="muted">{entry.local_time}</span>{/if}
                  {#if entry.duration_minutes != null}<span class="muted">
                      {entry.duration_minutes} min
                    </span>{/if}
                  {#if inbox}
                    <details
                      name="inbox-plan"
                      class="inbox-plan-menu"
                      ontoggle={positionChoices}
                    >
                      <summary>Plan…</summary>
                      <div class="inbox-plan-choices">
                        {#each [['Today', today], ['Tomorrow', add(today, 1)], ['Next week', add(calendarDays(today, 'Week', prefs.week_start)[0], 7)], ['In 2 weeks', add(today, 14)], ['Next month', add(calendarDays(today, 'Month', 1).at(-1), 1)]] as [name, day]}
                          <button
                            disabled={busy}
                            onclick={(e) => {
                              e.currentTarget.closest('details').open = false;
                              quick(entry, day);
                            }}
                          >
                            {name}
                          </button>
                        {/each}
                        <button
                          onclick={(e) => {
                            e.currentTarget.closest('details').open = false;
                            planTask(entry);
                          }}
                        >
                          Choose date…
                        </button>
                      </div>
                    </details>
                    <button onclick={() => (moving = task)}>Move…</button>
                    <button
                      class="inbox-settle"
                      disabled={busy}
                      onclick={() => action(() => settle(task))}
                    >
                      Settle
                    </button>
                  {:else}
                    <button
                      aria-label={'Plan date and time for ' + task.title}
                      onclick={() => planTask(entry)}
                    >
                      <Icon name="clock" size={16} /> Plan
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
          {:else}<p class="muted">No tasks planned.</p>{/each}
        </section>
      {:else}<p class="muted mt-6">
          {inbox ? 'Your inbox is clear.' : 'No tasks planned for this period.'}
        </p>{/each}
      {#if model.next}<button class="secondary" disabled={loading} onclick={older}>
          Load older tasks
        </button>{/if}
    </section>
  {/if}
{/if}
{#if edit}
  <Dialog title="Plan task" onclose={() => (edit = null)}>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        action(() =>
          place(edit.entry, edit.date, edit.time, edit.minutes ?? null, edit.priority),
        );
      }}
    >
      <p>{edit.entry.task.title}</p>
      <label>Date<input type="date" bind:value={edit.date} required /></label>
      <label>Time<input type="time" bind:value={edit.time} /></label>
      <label>
        Duration in minutes<input
          type="number"
          min="0"
          max="5256000"
          bind:value={edit.minutes}
        />
      </label>
      <label>
        Priority<select bind:value={edit.priority}>
          {#each priorityNames as name, i}<option value={i}>P{i} · {name}</option>{/each}
        </select>
      </label>
      {#if edit.error}<p role="alert">{edit.error}</p>{/if}
      <button class="primary" disabled={busy}>Save plan</button>
      <button type="button" disabled={busy} onclick={() => quick(edit.entry, null)}>
        Remove from plan
      </button>
    </form>
  </Dialog>
{/if}
{#if moving}
  {#await import('./tasks/MoveDialog.svelte') then module}
    <module.default
      task={moving}
      onclose={() => (moving = null)}
      onmoved={() => {
        moving = null;
        refresh();
      }}
    />
  {/await}
{/if}
{#if exporting}
  <Dialog title="Export" onclose={() => (exporting = false)}>
    <div class="spa-filters">
      {#each ['pdf', 'txt', 'csv', 'tsv', 'json'] as format}
        <a
          href={'/api/v1/reports/export?' +
            new URLSearchParams({
              kind: plan ? 'plan' : 'inbox',
              format,
              ...(plan ? { from: days[0], to: days.at(-1) } : {}),
            })}
          download
        >
          {format.toUpperCase()}
        </a>
      {/each}
    </div>
  </Dialog>
{/if}
