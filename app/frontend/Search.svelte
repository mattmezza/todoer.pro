<script>
  import { onMount, tick } from 'svelte';
  import { appState, navigate } from './state.svelte.js';
  import { api } from './api.js';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import EmptyState from './EmptyState.svelte';
  import PageHeader from './PageHeader.svelte';
  import TaskIndicators from './TaskIndicators.svelte';

  let { modal = false } = $props();
  const defaults = {
    text: '',
    status: 'all',
    sort: 'relevance',
    entities: '',
    workspace_id: '',
    list_id: '',
    priority: '',
    recurrence: '',
  };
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
  const kinds = {
    workspace: ['Space', 'spaces'],
    list: ['List', 'list'],
    section: ['Section', 'panel'],
    task: ['Task', 'check'],
    comment: ['Comment', 'comment'],
    attachment: ['File', 'paperclip'],
    tag: ['Tag', 'pin'],
  };
  const sorts = {
    relevance: 'Relevance',
    title: 'Title',
    created: 'Date created',
    updated: 'Last updated',
    planned: 'Planned date',
    due: 'Due date',
    id: 'Reference',
  };
  let input = $state(),
    results = $state(),
    request;
  let query = $state({ ...defaults });
  let response = $state(),
    pending = $state(false),
    error = $state(),
    active = $state(-1),
    copied = $state(''),
    copyError = $state('');
  let serialized = $derived(JSON.stringify(clean(query)));
  let overview = $derived('/search?' + new URLSearchParams(clean(query)));
  let hits = $derived(response?.hits || []);
  let filterCount = $derived(
    Object.entries(clean(query)).filter(
      ([key, value]) => key !== 'text' && value !== defaults[key],
    ).length,
  );
  let selectedSpace = $derived(
    appState.session.spaces.find((space) => space.reference === query.workspace_id),
  );
  let lists = $derived(
    selectedSpace
      ? appState.session.lists.filter((list) => list.workspace_id === selectedSpace.id)
      : appState.session.lists,
  );

  onMount(() => input.focus({ preventScroll: true }));

  $effect(() => {
    if (modal) return;
    const params = appState.url.searchParams;
    const values = { ...defaults, text: params.get('q') || params.get('query') || '' };
    for (const key of filters) if (params.has(key)) values[key] = params.get(key);
    query = values;
  });

  $effect(() => {
    const data = JSON.parse(serialized);
    response = undefined;
    active = -1;
    error = undefined;
    copied = copyError = '';
    pending = !modal || !!data.text;
    if (modal && !data.text) return;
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
    error = undefined;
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
      if (!controller.signal.aborted) error = { message: e.message, cursor };
    } finally {
      if (!controller.signal.aborted) pending = false;
    }
  }

  function link(hit) {
    // Comments and files carry the reference of their owning task.
    const id = encodeURIComponent(hit.reference?.slice(1) || hit.task_id || hit.id);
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

  async function key(event, index = -1) {
    if (event.isComposing) return;
    if (modal && event.key === 'Enter') {
      event.preventDefault();
      navigate(!event.shiftKey && hits[active] ? link(hits[active]) : overview);
      return;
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
      copied = hit.kind + hit.id;
      copyError = '';
    } catch {
      copyError = 'Could not copy ' + hit.reference + '.';
    }
  }

  function clearText() {
    query.text = '';
    input.focus();
  }

  function clearFilters() {
    query = { ...defaults, text: query.text };
  }
</script>

{#snippet clearButton()}
  {#if query.text}
    <button
      class="discovery-icon-button"
      type="button"
      aria-label="Clear search"
      onclick={clearText}
    >
      <Icon name="close" size={16} />
    </button>
  {/if}
{/snippet}

{#snippet hitBody(hit)}
  {@const [label, icon] = kinds[hit.kind] || [hit.kind, 'search']}
  <span class="discovery-mark"><Icon name={icon} size={18} /></span>
  <span class="search-hit-copy">
    <span class="search-hit-name">
      <strong
        class="priority-title"
        data-priority={hit.kind === 'task' ? hit.priority : undefined}
      >
        {hit.title || label}
      </strong>
      <TaskIndicators subtasks={hit.subtask_count} comments={hit.comment_count} />
    </span>
    <span class="search-hit-context">
      {label}{hit.complete ? ' · completed' : ''}{hit.context?.length
        ? ' · ' + hit.context.map((item) => item.title).join(' / ')
        : ''}
    </span>
    {#if hit.snippet && hit.snippet !== hit.title}
      <span class="search-hit-snippet">{hit.snippet}</span>
    {/if}
  </span>
{/snippet}

{#snippet copyButton(hit)}
  {@const didCopy = copied === hit.kind + hit.id}
  {#if hit.reference}
    <button
      type="button"
      class="discovery-icon-button omnibar-copy-reference"
      aria-label={'Copy reference ' + hit.reference}
      title={didCopy ? 'Reference copied' : 'Copy reference ' + hit.reference}
      onclick={() => copy(hit)}
      data-copied={didCopy || undefined}
    >
      <span>{hit.reference}</span><Icon name={didCopy ? 'check' : 'copy'} size={16} />
    </button>
  {/if}
{/snippet}

{#snippet failure()}
  <div class="discovery-error" role="alert">
    {error.message}
    <button type="button" class="quiet" onclick={() => search(query, error.cursor)}>
      Retry
    </button>
  </div>
{/snippet}

{#if modal}
  <div class="search-field">
    <Icon name="search" />
    <!-- svelte-ignore a11y_autofocus (This is the primary input in a user-opened dialog.) -->
    <input
      id="omnibar-query"
      bind:this={input}
      type="search"
      maxlength="500"
      autocomplete="off"
      autofocus
      aria-label="Search everything"
      placeholder="Search everything…"
      aria-controls={hits.length ? 'omnibar-results' : undefined}
      aria-activedescendant={active >= 0 ? 'hit-' + active : undefined}
      bind:value={query.text}
      onkeydown={(event) => key(event)}
    />
    {@render clearButton()}
  </div>
  <section class="quick-search-results" aria-label="Search results" aria-busy={pending}>
    {#if error}
      {@render failure()}
    {:else if pending}
      <Loading kind="rows" count={2} label="Searching…" />
    {:else if hits.length}
      <p class="quick-search-status" role="status">
        {response.total > hits.length ? hits.length + ' of ' : ''}{response.total}
        {response.total === 1 ? 'match' : 'matches'}
      </p>
      <div
        id="omnibar-results"
        role="grid"
        aria-label="Quick search results"
        bind:this={results}
      >
        {#each hits as hit, i (hit.kind + hit.id)}
          <div
            class="search-hit omnibar-result"
            role="row"
            tabindex="-1"
            id={'hit-' + i}
            aria-selected={active === i}
            onpointerenter={() => (active = i)}
          >
            <div role="gridcell">
              <a class="search-hit-link" href={link(hit)}>{@render hitBody(hit)}</a>
            </div>
            <div role="gridcell">{@render copyButton(hit)}</div>
          </div>
        {/each}
      </div>
    {:else}
      <EmptyState
        icon="search"
        title={response ? 'No matches' : 'Search your workspace'}
        description={response
          ? 'Try a different word or a shorter search.'
          : 'Find tasks, lists, spaces, comments, tags and files.'}
      />
    {/if}
  </section>
  <p class="sr-only" role="status">{copyError || (copied ? 'Reference copied.' : '')}</p>
  <footer class="quick-search-footer">
    <div class="quick-search-keys">
      <span><kbd>↑</kbd> <kbd>↓</kbd> Move</span>
      <span><kbd>↵</kbd> Open</span>
    </div>
    <a href={overview} class="quiet">
      View all results &amp; filters <span aria-hidden="true">→</span>
    </a>
  </footer>
{:else}
  <PageHeader title="Search" icon="search" class="discovery-heading" />
  <div class="discovery-page">
    <form
      class="search-filter-form"
      onsubmit={(event) => {
        event.preventDefault();
        navigate(overview);
      }}
    >
      <div class="search-query-row">
        <div class="search-field">
          <Icon name="search" />
          <input
            bind:this={input}
            type="search"
            maxlength="500"
            aria-label="Search"
            placeholder="Search tasks, files, tags…"
            bind:value={query.text}
            onkeydown={(event) => key(event)}
          />
          {@render clearButton()}
        </div>
        <button class="primary">Search</button>
      </div>
      <details class="search-filters">
        <summary>
          <Icon name="adjustments" size={17} /> Filters
          {#if filterCount}
            <span class="discovery-count" aria-label={filterCount + ' active filters'}>
              {filterCount}
            </span>
          {/if}
          <Icon name="chevron-down" class="filter-chevron" size={16} />
        </summary>
        <div class="search-filter-options">
          <fieldset class="search-filter-group">
            <legend>Scope</legend>
            <div class="search-filter-grid">
              <label class="field">
                Type
                <select bind:value={query.entities}>
                  <option value="">Everything</option>
                  {#each Object.entries(kinds) as [kind, [label]]}
                    <option value={kind}>{label}</option>
                  {/each}
                </select>
              </label>
              <label class="field">
                Space
                <select
                  bind:value={query.workspace_id}
                  onchange={(event) => {
                    const space = appState.session.spaces.find(
                      (item) => item.reference === event.currentTarget.value,
                    );
                    if (
                      space &&
                      !appState.session.lists.some(
                        (list) =>
                          list.workspace_id === space.id &&
                          list.reference === query.list_id,
                      )
                    ) {
                      query.list_id = '';
                      query.section_id = '';
                    }
                  }}
                >
                  <option value="">All spaces</option>
                  {#each appState.session.spaces as space (space.id)}
                    <option value={space.reference}>{space.title}</option>
                  {/each}
                </select>
              </label>
              <label class="field">
                List
                <select
                  bind:value={query.list_id}
                  onchange={() => (query.section_id = '')}
                >
                  <option value="">All lists</option>
                  {#each lists as list (list.id)}
                    <option value={list.reference}>{list.title}</option>
                  {/each}
                </select>
              </label>
            </div>
          </fieldset>
          <fieldset class="search-filter-group">
            <legend>Task details</legend>
            <div class="search-filter-grid">
              <label class="field">
                Status
                <select bind:value={query.status}>
                  <option value="all">Open and completed</option>
                  <option value="open">Open</option>
                  <option value="completed">Completed</option>
                </select>
              </label>
              <label class="field">
                Priority
                <select bind:value={query.priority}>
                  <option value="">Any priority</option>
                  {#each [0, 1, 2, 3, 4] as i}
                    <option value={String(i)}>P{i}</option>
                  {/each}
                </select>
              </label>
              <label class="field">
                Recurrence
                <select bind:value={query.recurrence}>
                  <option value="">All tasks</option>
                  <option value="any">Recurring tasks</option>
                  <option value="none">Non-recurring tasks</option>
                </select>
              </label>
              <label class="field">
                Tag<input bind:value={query.tag} placeholder="+home" />
              </label>
            </div>
          </fieldset>
          <div class="search-date-ranges">
            {#each ['planned', 'due'] as field}
              <fieldset class="search-filter-group">
                <legend>{field === 'planned' ? 'Planned' : 'Due'} date</legend>
                <div class="search-filter-grid">
                  <label class="field">
                    From<input type="date" bind:value={query[field + '_from']} />
                  </label>
                  <label class="field">
                    Through<input type="date" bind:value={query[field + '_to']} />
                  </label>
                </div>
              </fieldset>
            {/each}
          </div>
          <div class="search-filter-actions">
            <label class="field">
              Sort
              <select bind:value={query.sort}>
                {#each Object.entries(sorts) as [order, label]}
                  <option value={order}>{label}</option>
                {/each}
              </select>
            </label>
            <button
              type="button"
              class="secondary"
              disabled={!filterCount}
              onclick={clearFilters}
            >
              Clear filters
            </button>
          </div>
        </div>
      </details>
    </form>
    <section
      class="spa-results search-results"
      aria-label="Search results"
      aria-busy={pending}
      data-planning-rows
      bind:this={results}
    >
      {#if response}
        <p class="discovery-section-header" role="status">
          {response.total > hits.length ? hits.length + ' of ' : ''}{response.total}
          {response.total === 1 ? 'result' : 'results'}
        </p>
      {:else}
        <h2 class="discovery-section-header">Results</h2>
      {/if}
      {#if error}{@render failure()}{/if}
      {#if pending && !response}
        <Loading kind="rows" label="Searching…" />
      {:else if response}
        {#each hits as hit, i (hit.kind + hit.id)}
          <article class="search-hit" data-planning-task={hit.task_id}>
            <a
              class="task-title search-hit-link"
              href={link(hit)}
              onkeydown={(event) => key(event, i)}
            >
              {@render hitBody(hit)}
            </a>
            {@render copyButton(hit)}
          </article>
        {:else}
          <EmptyState
            icon="search"
            title="No matching items."
            description="Try a shorter search or clear the filters."
          >
            {#if filterCount}
              <button type="button" class="secondary" onclick={clearFilters}>
                Clear filters
              </button>
            {/if}
          </EmptyState>
        {/each}
        {#if response.next_cursor && !error}
          <footer class="discovery-section-footer">
            <button
              class="secondary"
              disabled={pending}
              onclick={() => search(query, response.next_cursor)}
            >
              {pending ? 'Loading…' : 'More results'}
            </button>
          </footer>
        {/if}
      {/if}
      <div class="sr-only" role="status">
        {copyError || (copied ? 'Reference copied.' : '')}
      </div>
    </section>
  </div>
{/if}
