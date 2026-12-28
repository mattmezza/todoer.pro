<script>
  import Icon from '../Icon.svelte';
  import Loading from '../Loading.svelte';
  import { api } from '../api.js';
  import { appState, navigate } from '../state.svelte.js';

  const ranges = [
    ['mtd', 'This month'],
    ['wtd', 'This week'],
    ['today', 'Today'],
    ['yesterday', 'Yesterday'],
    ['last_week', 'Last week'],
    ['last_month', 'Last month'],
    ['ytd', 'This year'],
    ['all', 'All time'],
    ['custom', 'Custom dates'],
  ];
  const views = [
    ['progress', 'Progress', 'chart-bars'],
    ['overdue', 'Overdue', 'clock'],
    ['upcoming', 'Upcoming', 'calendar'],
  ];
  const dates = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const calendarDate = (date) => new Date(date + 'T12:00Z');
  const dateLabel = (date) => dates.format(calendarDate(date));
  let report = $state(null);
  let retry = $state(0);
  let requested;
  let error = $state('');
  let from = $state('');
  let to = $state('');
  let query = $derived(appState.url.searchParams);
  let range = $derived(query.get('range') || (query.has('from') ? 'custom' : 'mtd'));
  let customFrom = $derived(query.get('from') || '');
  let customTo = $derived(query.get('to') || customFrom);
  let view = $derived(
    views.find(([key]) => key === query.get('view'))?.[0] || 'progress',
  );
  let endpoint = $derived.by(() => {
    const params = new URLSearchParams(query);
    params.delete('view');
    params.set('range', range);
    return '/review?' + params;
  });
  let observedTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: report?.timezone,
    }),
  );
  let maxCompleted = $derived(
    Math.max(1, ...(report?.daily.map((day) => day.completed_leaf) || [])),
  );

  $effect(() => {
    from = customFrom;
    to = customTo;
  });

  $effect(() => {
    appState.revision;
    retry;
    const url = endpoint;
    if (url !== requested) report = null;
    requested = url;
    const controller = new AbortController();
    error = '';
    api(url, 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        report = value;
      })
      .catch((problem) => {
        if (!controller.signal.aborted) error = problem.message;
      });
    return () => controller.abort();
  });

  function rangeLink(value) {
    const params = new URLSearchParams(query);
    params.set('range', value);
    if (value === 'custom') {
      const today = report?.today || new Date().toISOString().slice(0, 10);
      params.set('from', from || report?.from || today);
      params.set('to', to || report?.to || today);
    } else {
      params.delete('from');
      params.delete('to');
    }
    return '/review?' + params;
  }

  function viewLink(value) {
    const params = new URLSearchParams(query);
    if (value === 'progress') params.delete('view');
    else params.set('view', value);
    return params.size ? '/review?' + params : '/review';
  }
</script>

<svelte:head><title>Review · Todoer</title></svelte:head>

<div class="review-workspace">
  <header class="review-header">
    <div>
      <h1>Review</h1>
      {#if report}
        <p title={report.timezone}>
          {dates.formatRange(calendarDate(report.from), calendarDate(report.to))}
        </p>
      {/if}
    </div>
    <label class="review-range">
      <Icon name="calendar" size={17} />
      <span class="sr-only">Date range</span>
      <select
        value={range}
        onchange={(event) => navigate(rangeLink(event.currentTarget.value))}
      >
        {#each ranges as [key, label] (key)}
          <option value={key}>{label}</option>
        {/each}
      </select>
    </label>
  </header>

  {#if range === 'custom'}
    <form
      class="review-dates"
      onsubmit={(event) => {
        event.preventDefault();
        navigate(rangeLink('custom'));
      }}
    >
      <label>From<input type="date" bind:value={from} required /></label>
      <label>
        Through<input type="date" bind:value={to} min={from || undefined} required />
      </label>
      <button class="primary">Apply dates</button>
    </form>
  {/if}

  {#if error}<p role="alert">
      {error} <button type="button" class="quiet" onclick={() => retry++}>Retry</button>
    </p>{/if}
  {#if report}
    <dl class="review-summary">
      <div>
        <dt><Icon name="check" size={16} /> Completed</dt>
        <dd>{report.completed_leaf.toLocaleString()}</dd>
      </div>
      <div>
        <dt><Icon name="calendar" size={16} /> Planned tasks</dt>
        <dd>
          {report.planned_completed_leaf.toLocaleString()}
          <span>of {report.planned_leaf.toLocaleString()} completed</span>
        </dd>
      </div>
      <div>
        <dt><Icon name="clock" size={16} /> Overdue now</dt>
        <dd>{report.overdue_now.toLocaleString()}</dd>
      </div>
    </dl>
  {/if}

  <nav class="review-views" aria-label="Review sections">
    {#each views as [key, label, icon] (key)}
      <a href={viewLink(key)} aria-current={key === view ? 'page' : undefined}>
        <Icon name={icon} size={16} />{label}
      </a>
    {/each}
  </nav>

  {#if report}
    {#if view === 'progress'}
      <section class="review-section" aria-labelledby="review-completed">
        <h2 id="review-completed">Completions by day</h2>
        {#if report.completed_leaf}
          <div class="review-plot">
            <div class="review-plot-counts" aria-hidden="true">
              <span>{maxCompleted}</span><span>0</span>
            </div>
            <svg
              viewBox="0 0 800 144"
              preserveAspectRatio="none"
              role="img"
              aria-label="Completed tasks by day. Daily counts are available below."
            >
              <path
                d="M0 4h800 M0 72h800 M0 140h800"
                vector-effect="non-scaling-stroke"
              />
              {#each report.daily as day, index (day.date)}
                {@const step = 800 / report.daily.length}
                {@const width = Math.min(step * 0.68, 34)}
                {@const height = (day.completed_leaf / maxCompleted) * 136}
                {#if height}
                  <rect
                    x={index * step + (step - width) / 2}
                    y={140 - height}
                    {width}
                    {height}
                    rx={Math.min(width / 3, 4)}
                  >
                    <title>{dateLabel(day.date)} · {day.completed_leaf} completed</title>
                  </rect>
                {/if}
              {/each}
            </svg>
            <div class="review-plot-dates">
              <time datetime={report.from}>{dateLabel(report.from)}</time>
              {#if report.to !== report.from}<time datetime={report.to}>
                  {dateLabel(report.to)}
                </time>{/if}
            </div>
          </div>
          <details class="review-disclosure">
            <summary><Icon name="chevron-down" size={15} /> Daily counts</summary>
            <div class="review-table-wrap">
              <table>
                <thead>
                  <tr><th scope="col">Date</th><th scope="col">Completed tasks</th></tr>
                </thead>
                <tbody>
                  {#each report.daily as day (day.date)}
                    <tr>
                      <th scope="row">
                        <time datetime={day.date}>{dateLabel(day.date)}</time>
                      </th><td>{day.completed_leaf}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </details>
        {:else}
          {@render empty(
            'chart-bars',
            'No completions in this range',
            'Choose a different date range to see more of your history.',
          )}
        {/if}
      </section>
    {:else if view === 'overdue'}
      <section class="review-section" aria-labelledby="review-overdue">
        <h2 id="review-overdue">Overdue trend</h2>
        {#if report.overdue_trend.length}
          <p>
            Observations in {report.timezone}. Partial days cover only the lists observed.
          </p>
          <div class="review-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th><th scope="col">Overdue</th><th scope="col">
                    Observed at
                  </th>
                </tr>
              </thead>
              <tbody>
                {#each report.overdue_trend as day (day.date)}
                  <tr>
                    <th scope="row">
                      <time datetime={day.date}>{dateLabel(day.date)}</time>
                      <small>
                        {day.observed_lists} of {day.current_lists} lists{day.complete_coverage
                          ? ''
                          : ' · partial'}
                      </small>
                    </th>
                    <td>{day.overdue_leaf}</td>
                    <td>
                      {#each [...new Set( [day.first_observed_at, day.last_observed_at] )] as observed, i (observed)}
                        {i ? ' – ' : ''}<time
                          datetime={new Date(observed * 1000).toISOString()}
                        >
                          {observedTime.format(observed * 1000)}
                        </time>
                      {/each}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          {@render empty(
            'clock',
            'No overdue observations',
            'Daily overdue totals will appear here as they are recorded.',
          )}
        {/if}
      </section>
    {:else}
      <section class="review-section" aria-labelledby="review-upcoming">
        <h2 id="review-upcoming">Upcoming commitments</h2>
        <p>Planned tasks and deadlines in the next seven days.</p>
        {#if report.upcoming.length}
          <ul class="review-agenda">
            {#each report.upcoming as item (item.task.id)}
              <li>
                <a
                  class="priority-title"
                  data-priority={item.priority}
                  href={'/tasks/' + item.public_reference}
                >
                  {item.task.title}
                </a>
                <time datetime={item.on}>{dateLabel(item.on)}</time>
              </li>
            {/each}
          </ul>
          {#if report.upcoming_total > report.upcoming.length}
            <p>
              Showing {report.upcoming.length} of {report.upcoming_total} commitments.
            </p>
          {/if}
        {:else}
          {@render empty('calendar', 'Nothing scheduled in the next seven days', '')}
        {/if}
      </section>
    {/if}
    {#if report.notes.length}
      <details class="review-disclosure review-notes">
        <summary>
          <Icon name="chevron-down" size={15} /> How this review is counted
        </summary>
        <ul>
          {#each report.notes as note (note)}<li>{note}</li>{/each}
        </ul>
      </details>
    {/if}
  {:else if !error}
    <Loading kind="rows" label="Loading review…" />
  {/if}
</div>

{#snippet empty(icon, title, description)}
  <div class="review-empty">
    <Icon name={icon} size={24} />
    <div>
      <h3>{title}</h3>
      {#if description}<p>{description}</p>{/if}
    </div>
  </div>
{/snippet}
