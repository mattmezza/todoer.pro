<script>
  import { onMount, tick } from 'svelte';
  import { appState, navigate } from './state.svelte.js';
  import { api } from './api.js';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import EmptyState from './EmptyState.svelte';
  import TaskIndicators from './TaskIndicators.svelte';

  let { modal = false } = $props();
  const defaults = { text: '', status: 'all', sort: 'relevance' };
  const filters = [
    'workspace_id',
    'list_id',
    'section_id',
    'priority',
    'tag',
    'due_from',
    'due_to',
    'planned_from',
    'planned_to',
    'recurrence',
    'sort',
    'status',
    'text',
    'entities',
  ];
  let input = $state(),
    results = $state(),
    request;
  let query = $state({ ...defaults });
  let response = $state(),
    pending = $state(false),
    error = $state(''),
    active = $state(-1),
    copied = $state(''),
    copyError = $state('');
  let overview = $derived('/search?' + new URLSearchParams(clean(query)));
  let hits = $derived(response?.hits || []);

  onMount(() => {
    input.focus({ preventScroll: true });
    return () => request?.abort();
  });

  $effect(() => {
    if (modal) return;
    const params = appState.url.searchParams;
    const values = { ...defaults, text: params.get('q') || params.get('query') || '' };
    for (const key of filters) if (params.has(key)) values[key] = params.get(key);
    query = values;
  });
  $effect(() => {
    const data = clean(query);
    response = undefined;
    active = -1;
    error = copied = copyError = '';
    const shouldSearch = !modal || !!data.text;
    pending = shouldSearch;
    if (!shouldSearch) return;
    const timer = setTimeout(() => search(data), 180);
    return () => {
      clearTimeout(timer);
      request?.abort();
    };
  });

  function clean(data) {
    const values = { ...data, text: (data.text || '').trim() };
    return Object.fromEntries(
      Object.entries(values).filter(([, v]) => v != null && v !== ''),
    );
  }
  async function search(data, cursor) {
    request?.abort();
    const controller = (request = new AbortController());
    pending = true;
    error = '';
    const q = clean(data);
    if (q.workspace_id)
      q.workspace_id =
        appState.session.spaces.find((s) => s.reference === q.workspace_id)?.id ||
        q.workspace_id;
    if (q.list_id)
      q.list_id =
        appState.session.lists.find((l) => l.reference === q.list_id)?.id || q.list_id;
    if (q.priority != null) q.priority = Number(q.priority);
    if (q.entities) q.entities = [q.entities];
    if (q.tag) q.tag = q.tag.replace(/^\+/, '');
    try {
      const result = await api(
        '/query',
        'POST',
        { ...q, cursor, limit: modal ? 8 : 30 },
        {},
        controller.signal,
      );
      if (controller.signal.aborted) return;
      response = cursor
        ? { ...result, hits: [...response.hits, ...result.hits] }
        : result;
      if (modal && result.hits.length) active = 0;
    } catch (e) {
      if (!controller.signal.aborted) error = e.message;
    } finally {
      if (!controller.signal.aborted) pending = false;
    }
  }
  function link(hit) {
    // Search references include their sigil. Comments and files carry
    // the reference of their owning task.
    const id = encodeURIComponent(hit.reference.slice(1));
    if (hit.kind === 'workspace') return '/space/' + id;
    if (hit.kind === 'list') return '/lists/' + id;
    if (hit.kind === 'section')
      return (
        '/lists/' +
        encodeURIComponent(
          appState.session.lists.find((l) => l.id === hit.list_id)?.reference ||
            hit.list_id,
        ) +
        '?section=' +
        id
      );
    if (hit.kind === 'tag') return '/search?tag=' + id;
    return '/tasks/' + id;
  }
  function context(hit) {
    return (hit.context || []).map((item) => item.title);
  }
  async function key(event, index = -1) {
    if (event.isComposing) return;
    if (modal && event.key === 'Enter') {
      event.preventDefault();
      navigate(hits[active] ? link(hits[active]) : overview);
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !hits.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    if (modal) {
      active = (active + step + hits.length) % hits.length;
      await tick();
      results?.children[active]?.scrollIntoView({ block: 'nearest' });
    } else if (index + step < 0) input.focus();
    else results?.querySelectorAll('a.task-title')[index + step]?.focus();
  }
  async function copy(hit) {
    try {
      await navigator.clipboard.writeText(hit.reference);
      copied = hit.id;
      copyError = '';
    } catch {
      copyError = 'Could not copy. Select ' + hit.reference + ' instead.';
    }
  }
</script>

{#snippet indicators(hit)}
  <TaskIndicators subtasks={hit.subtask_count} comments={hit.comment_count} />
{/snippet}
{#snippet failure()}
  <p role="alert">
    {error} <button type="button" onclick={() => search(query)}>Retry</button>
  </p>
{/snippet}

{#if modal}
  <div class="omnibar-heading">
    <input
      id="omnibar-query"
      bind:this={input}
      type="search"
      maxlength="500"
      autocomplete="off"
      aria-label="Search everything"
      placeholder="Search everything…"
      aria-controls="omnibar-results"
      aria-activedescendant={active >= 0 ? 'hit-' + active : undefined}
      bind:value={query.text}
      onkeydown={(event) => key(event)}
    />
    <button
      type="button"
      aria-label="Close quick search"
      onclick={() => (appState.search = false)}
    >
      <Icon name="close" />
    </button>
  </div>
  {#if error}<div class="omnibar-status">{@render failure()}</div>
  {:else if !pending}
    <p class="omnibar-status" role="status">
      <Icon
        name={copied ? 'check' : response && !hits.length ? 'search' : 'info'}
        class="omnibar-status-icon"
      />
      {copyError ||
        (copied
          ? 'Reference copied.'
          : !response
            ? 'Search tasks, spaces, lists, comments, tags and files.'
            : !hits.length
              ? 'No matches. Try a different word or a shorter search.'
              : response.total +
                (response.total === 1 ? ' matching entry.' : ' matching entries.') +
                ' Showing the most relevant.')}
    </p>
  {/if}
  <section aria-label="Search results" aria-busy={pending}>
    <div
      id="omnibar-results"
      role="grid"
      aria-label="Quick search results"
      bind:this={results}
    >
      {#each hits as hit, i (hit.kind + hit.id)}
        <div
          class="omnibar-result"
          role="row"
          tabindex="-1"
          id={'hit-' + i}
          aria-selected={active === i}
          onpointerenter={() => (active = i)}
        >
          <div role="gridcell">
            <a href={link(hit)}>
              <strong
                class="priority-title"
                data-priority={hit.kind === 'task' ? hit.priority : undefined}
              >
                {hit.title || hit.kind}
              </strong>
              {@render indicators(hit)}
              <small>
                {[hit.kind, hit.complete && 'completed', ...context(hit)]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {#if hit.snippet && hit.snippet !== hit.title}<span class="omnibar-snippet">
                  {hit.snippet}
                </span>{/if}
            </a>
          </div>
          {#if hit.reference}<div role="gridcell">
              <button
                type="button"
                class="omnibar-copy-reference"
                aria-label={'Copy reference ' + hit.reference}
                title={'Copy reference ' + hit.reference}
                onclick={() => copy(hit)}
                data-copied={copied === hit.id || undefined}
              >
                <span>{hit.reference}</span><Icon
                  name={copied === hit.id ? 'check' : 'copy'}
                />
              </button>
            </div>{/if}
        </div>
      {/each}
    </div>
    {#if pending}<Loading label="Searching…" />{/if}
  </section>
  <footer>
    <a href={overview}>View all results &amp; filters →</a><Icon name="info" />
  </footer>
{:else}
  <header class="planning-welcome">
    <h1>Search</h1>
    <p class="planning-intro">Find a task, a thought, or the right place for it.</p>
  </header>
  <form
    class="search-filter-form"
    onsubmit={(e) => {
      e.preventDefault();
      navigate(overview);
    }}
  >
    <div class="search-query-row">
      <input
        bind:this={input}
        type="search"
        maxlength="500"
        aria-label="Search"
        placeholder="Search tasks, notes, tags…"
        bind:value={query.text}
        onkeydown={(e) => key(e)}
      />
      <button class="primary">Search</button>
    </div>
    <details class="search-filters">
      <summary>
        <Icon name="adjustments" /> Filters <Icon
          name="chevron-down"
          class="filter-chevron"
        />
      </summary>
      <div class="search-filter-grid">
        <label>
          Status<select bind:value={query.status}>
            <option value="all">Open and completed</option><option value="open">
              Open
            </option><option value="completed">Completed</option>
          </select>
        </label>
        <label>
          Space<select bind:value={query.workspace_id}>
            <option value="">
              All spaces
            </option>{#each appState.session.spaces as space}<option
                value={space.reference}
              >
                {space.title}
              </option>{/each}
          </select>
        </label>
        <label>
          List<select bind:value={query.list_id}>
            <option value="">
              All lists
            </option>{#each appState.session.lists as list}<option value={list.reference}>
                {list.title}
              </option>{/each}
          </select>
        </label>
        <label>Tag<input bind:value={query.tag} placeholder="+home" /></label>
        <label>
          Priority<select bind:value={query.priority}>
            <option value="">Any priority</option>{#each [0, 1, 2, 3, 4] as i}<option
                value={String(i)}
              >
                P{i}
              </option>{/each}
          </select>
        </label>
        <label>
          Recurrence<select bind:value={query.recurrence}>
            <option value="">All tasks</option><option value="any">
              Recurring tasks
            </option><option value="none">Non-recurring tasks</option>
          </select>
        </label>
        <label>
          Type<select bind:value={query.entities}>
            <option value="">
              Everything
            </option>{#each ['workspace', 'list', 'section', 'task', 'comment', 'attachment', 'tag'] as kind}<option>
                {kind}
              </option>{/each}
          </select>
        </label>
        <label>
          Sort<select bind:value={query.sort}>
            {#each ['relevance', 'title', 'created', 'updated', 'planned', 'due', 'id'] as order}<option>
                {order}
              </option>{/each}
          </select>
        </label>
        <button type="button" onclick={() => (query = { ...defaults, text: query.text })}>
          Clear filters
        </button>
      </div>
      <div class="search-date-ranges">
        {#each ['planned', 'due'] as field}
          <fieldset>
            <legend>{field === 'planned' ? 'Planned' : 'Due'} date</legend>
            <div>
              <label>From<input type="date" bind:value={query[field + '_from']} /></label>
              <label>
                Through<input type="date" bind:value={query[field + '_to']} />
              </label>
            </div>
          </fieldset>
        {/each}
      </div>
    </details>
  </form>
  <section
    class="spa-results"
    aria-label="Search results"
    aria-busy={pending}
    data-planning-rows
    bind:this={results}
  >
    {#if error}{@render failure()}
    {:else if pending && !response}<Loading kind="rows" label="Searching…" />
    {:else if response}
      <p class="muted" role="status">
        {response.total}
        {response.total === 1 ? 'result' : 'results'} · Matches words that start with your search
        terms.
      </p>
      {#each hits as hit, i (hit.kind + hit.id)}
        <article class="task" data-planning-task={hit.task_id}>
          <div class="task-content">
            <span class="eyebrow block">
              {hit.kind}{hit.complete ? ' · completed' : ''}
            </span>
            <a
              class="task-title priority-title"
              data-priority={hit.kind === 'task' ? hit.priority : undefined}
              href={link(hit)}
              onkeydown={(e) => key(e, i)}
            >
              {hit.title || hit.kind}
            </a>
            {#if hit.context?.length}<p class="muted text-sm">
                {context(hit).join(' / ')}
              </p>{/if}
            {#if hit.snippet && hit.snippet !== hit.title}<p
                class="task-description whitespace-pre-wrap"
              >
                {hit.snippet}
              </p>{/if}
          </div>
          {@render indicators(hit)}
        </article>
      {:else}<EmptyState
          icon="search"
          title="No matching items."
          description="Try a shorter prefix or change the filters."
        />{/each}
      {#if response.next_cursor}<button
          class="secondary mt-4"
          disabled={pending}
          onclick={() => search(query, response.next_cursor)}
        >
          {pending ? 'Loading…' : 'More results'}
        </button>{/if}
    {/if}
  </section>
{/if}
