<script>
  import { api } from '../api.js';
  import { appState, navigate } from '../state.svelte.js';

  const ranges = [
    ['all', 'All'],
    ['ytd', 'YTD'],
    ['last_month', 'Last month'],
    ['mtd', 'MTD'],
    ['last_week', 'Last week'],
    ['wtd', 'WTD'],
    ['yesterday', 'Yesterday'],
    ['today', 'Today'],
    ['custom', 'Custom'],
  ];
  let report = $state(null);
  let error = $state('');
  let from = $state('');
  let to = $state('');
  let range = $derived(
    appState.url.searchParams.get('range') ||
      (appState.url.searchParams.has('from') ? 'custom' : 'last_month'),
  );
  let maxCompleted = $derived(
    Math.max(1, ...(report?.daily.map((day) => day.completed_leaf) || [])),
  );
  let maxOverdue = $derived(
    Math.max(1, ...(report?.overdue_trend.map((day) => day.overdue_leaf) || [])),
  );

  $effect(() => {
    appState.revision;
    const url = '/review' + appState.url.search;
    const controller = new AbortController();
    error = '';
    api(url, 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        report = value;
        from = value.from;
        to = value.to;
      })
      .catch((problem) => {
        if (!controller.signal.aborted) error = problem.message;
      });
    return () => controller.abort();
  });

  function rangeLink(value) {
    const query = new URLSearchParams(appState.url.search);
    query.set('range', value);
    if (value === 'custom') {
      const today = report?.today || new Date().toISOString().slice(0, 10);
      query.set('from', from || today);
      query.set('to', to || today);
    } else {
      query.delete('from');
      query.delete('to');
    }
    return '/review?' + query;
  }
</script>

<div class="review">
  <h1>Review</h1>
  <nav class="review-shortcuts" aria-label="Review range">
    {#each ranges as [key, label] (key)}
      <a href={rangeLink(key)} aria-current={range === key ? 'page' : undefined}>
        {label}
      </a>
    {/each}
  </nav>
  {#if range === 'custom'}
    <form
      class="review-form"
      onsubmit={(event) => {
        event.preventDefault();
        navigate(rangeLink('custom'));
      }}
    >
      <label>From<input type="date" bind:value={from} required /></label>
      <label>Through<input type="date" bind:value={to} required /></label>
      <button class="primary">Review dates</button>
    </form>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if report}
    <p class="muted" title={report.timezone}>{report.from} through {report.to}</p>
    <dl class="review-metrics">
      <div>
        <dt>Completed leaf tasks</dt>
        <dd>{report.completed_leaf}</dd>
      </div>
      <div>
        <dt>Planned / completed</dt>
        <dd>{report.planned_leaf} / {report.planned_completed_leaf}</dd>
      </div>
      <div>
        <dt>Overdue now</dt>
        <dd>{report.overdue_now}</dd>
      </div>
    </dl>
    <section class="review-panel" aria-labelledby="completed-work">
      <h2 id="completed-work">Completed work</h2>
      <svg
        class="review-chart"
        viewBox="0 0 800 150"
        role="img"
        aria-label="Completed leaf tasks by day"
      >
        <line x1="10" y1="130" x2="790" y2="130" stroke="currentColor" opacity=".2" />
        {#each report.daily as day, index (day.date)}
          {@const width = 780 / report.daily.length}
          {@const height = (day.completed_leaf / maxCompleted) * 112}
          <rect
            x={10 + (index + 0.125) * width}
            y={130 - height}
            width={Math.max(width * 0.75, 0.5)}
            {height}
          >
            <title>{day.date} · {day.completed_leaf} completed</title>
          </rect>
        {/each}
      </svg>
      <details>
        <summary>Daily counts</summary>
        <div class="review-scroll">
          <table>
            <thead><tr><th>Date</th><th>Completed leaf tasks</th></tr></thead>
            <tbody>
              {#each report.daily as day (day.date)}<tr>
                  <td>{day.date}</td><td>{day.completed_leaf}</td>
                </tr>{/each}
            </tbody>
          </table>
        </div>
      </details>
    </section>
    <section class="review-panel" aria-labelledby="overdue-trend">
      <h2 id="overdue-trend">Overdue trend</h2>
      {#if report.overdue_trend.length}
        <svg
          class="review-chart"
          viewBox="0 0 800 150"
          role="img"
          aria-label="Recorded overdue leaf tasks by day"
        >
          <line x1="10" y1="130" x2="790" y2="130" stroke="currentColor" opacity=".2" />
          {#each report.overdue_trend as day, index (day.date)}
            {@const width = 780 / report.overdue_trend.length}
            {@const height = (day.overdue_leaf / maxOverdue) * 112}
            <rect
              x={10 + (index + 0.125) * width}
              y={130 - height}
              width={Math.max(width * 0.75, 0.5)}
              {height}
              opacity={day.complete_coverage ? 1 : 0.5}
            >
              <title>
                {day.date} · {day.overdue_leaf} overdue ({day.observed_lists} of {day.current_lists}
                lists)
              </title>
            </rect>
          {/each}
        </svg>
        <details>
          <summary>Recorded counts</summary>
          <div class="review-scroll">
            <table>
              <thead><tr><th>Date</th><th>Overdue</th><th>Lists observed</th></tr></thead>
              <tbody>
                {#each report.overdue_trend as day (day.date)}<tr>
                    <td>{day.date}</td><td>{day.overdue_leaf}</td><td>
                      {day.observed_lists} / {day.current_lists}
                    </td>
                  </tr>{/each}
              </tbody>
            </table>
          </div>
        </details>
      {:else}<p class="muted">No overdue observations for this range yet.</p>{/if}
    </section>
    <section class="review-panel" aria-labelledby="upcoming">
      <h2 id="upcoming">Upcoming commitments</h2>
      <ul class="review-commitments">
        {#each report.upcoming as item (item.task.id)}
          <li>
            <a
              class="priority-title"
              data-priority={item.priority}
              href={'/tasks/' + item.task.id}
            >
              {item.task.title}
            </a>
            <span class="muted">{item.on}</span>
          </li>
        {:else}<li class="muted">No dated leaf tasks in the next seven days.</li>{/each}
      </ul>
      {#if report.upcoming_total > report.upcoming.length}
        <p class="muted">
          Showing {report.upcoming.length} of {report.upcoming_total} commitments.
        </p>
      {/if}
    </section>
    {#if report.notes.length}
      <details class="review-panel">
        <summary>How this review is counted</summary>
        <ul>
          {#each report.notes as note (note)}<li>{note}</li>{/each}
        </ul>
      </details>
    {/if}
  {:else if !error}
    <p role="status">Loading review…</p>
  {/if}
</div>
