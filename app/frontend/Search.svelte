<script>
  import { onMount } from 'svelte';
  import { appState, navigate } from './state.svelte.js';
  import { api } from './api.js';
  let { modal = false } = $props();
  let query = $state({ text: '', status: 'open', sort: 'relevance' });
  let input,
    response = $state(),
    error = $state(''),
    pending = $state(false),
    request;
  const fields = [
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
  function readQuery() {
    const params = appState.url.searchParams;
    const values = {
      text: params.get('q') || params.get('query') || '',
      status: 'open',
      sort: 'relevance',
    };
    for (const name of fields) if (params.has(name)) values[name] = params.get(name);
    return values;
  }
  onMount(() => {
    input.focus();
    return () => request?.abort();
  });
  $effect(() => {
    if (!modal) query = readQuery();
  });
  $effect(() => {
    const value = JSON.stringify(query);
    response = undefined;
    pending = true;
    error = '';
    const timer = setTimeout(() => search(JSON.parse(value)), 180);
    return () => {
      clearTimeout(timer);
      request?.abort();
    };
  });
  function clean(data) {
    return Object.fromEntries(
      Object.entries(data).filter(([, value]) => value != null && value !== ''),
    );
  }
  async function search(data, cursor) {
    request?.abort();
    const controller = (request = new AbortController());
    pending = true;
    error = '';
    const q = clean(data);
    if (q.priority != null) q.priority = Number(q.priority);
    if (q.entities) q.entities = [q.entities];
    try {
      const result = await api(
        '/query',
        'POST',
        { ...q, cursor, limit: 30 },
        {},
        controller.signal,
      );
      if (!controller.signal.aborted)
        response = cursor
          ? { ...result, hits: [...response.hits, ...result.hits] }
          : result;
    } catch (e) {
      if (!controller.signal.aborted) error = e.message;
    } finally {
      if (!controller.signal.aborted) pending = false;
    }
  }
  function go() {
    navigate('/search?' + new URLSearchParams(clean(query)));
  }
  function link(hit) {
    const id = encodeURIComponent(hit.id);
    if (hit.kind === 'workspace') return '/space/' + id;
    if (hit.kind === 'list') return '/lists/' + id;
    if (hit.kind === 'section') return '/lists/' + hit.list_id + '?section=' + id;
    if (hit.kind === 'tag') return '/search?tag=' + encodeURIComponent(hit.title);
    return '/tasks/' + encodeURIComponent(hit.task_id || hit.id);
  }
</script>

{#if !modal}<header class="planning-welcome"><h1>Search</h1></header>{/if}
<form
  class="spa-search"
  onsubmit={(e) => {
    e.preventDefault();
    go();
  }}
>
  <div class="flex gap-2">
    <input
      class="min-w-0 flex-1"
      bind:this={input}
      type="search"
      onkeydown={(e) => {
        if (e.key === 'ArrowDown' && response?.hits.length) {
          e.preventDefault();
          document.querySelector('.spa-results a')?.focus();
        }
      }}
      aria-label="Search"
      placeholder="Search tasks, lists, spaces and more…"
      bind:value={query.text}
    /><button class="primary">Search</button>
  </div>
  <details>
    <summary>Filters</summary>
    <div class="grid gap-3 my-3 sm:grid-cols-2">
      <label>
        Status<select bind:value={query.status}>
          <option value="open">Open</option><option value="completed">
            Completed
          </option><option value="all">All</option>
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
        Space<select bind:value={query.workspace_id}>
          <option value="">All spaces</option>{#each appState.session.spaces as w}<option
              value={w.id}
            >
              {w.title}
            </option>{/each}
        </select>
      </label>
      <label>
        List<select bind:value={query.list_id}>
          <option value="">All lists</option>{#each appState.session.lists as l}<option
              value={l.id}
            >
              {l.title}
            </option>{/each}
        </select>
      </label>
      <label>Tag<input bind:value={query.tag} /></label>
      <label>
        Priority<select bind:value={query.priority}>
          <option value="">Any</option>{#each [0, 1, 2, 3, 4] as i}<option
              value={String(i)}
            >
              P{i}
            </option>{/each}
        </select>
      </label>
      {#each ['due_from', 'due_to', 'planned_from', 'planned_to'] as key}<label>
          {key.replace('_', ' ')}<input type="date" bind:value={query[key]} />
        </label>{/each}
      <label>
        Sort<select bind:value={query.sort}>
          {#each ['relevance', 'title', 'created', 'updated', 'planned', 'due', 'id'] as order}<option>
              {order}
            </option>{/each}
        </select>
      </label>
      <button
        type="button"
        onclick={() => (query = { text: query.text, status: 'open', sort: 'relevance' })}
      >
        Clear filters
      </button>
    </div>
  </details>
</form>
<section aria-label="Search results" aria-busy={pending} class="spa-results">
  {#if error}<p role="alert">
      {error} <button onclick={() => search(query)}>Retry</button>
    </p>
  {:else if pending && !response}
    <p role="status"><span class="loading-spinner"></span> Searching…</p>
  {:else if response}
    <p class="muted" role="status">{response.total} results</p>
    {#each response.hits as hit (hit.kind + hit.id)}
      <a
        class="block py-3 border-b border-current/15 wrap-anywhere"
        href={link(hit)}
        onkeydown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const target =
            e.key === 'ArrowDown'
              ? e.currentTarget.nextElementSibling
              : e.currentTarget.previousElementSibling;
          if (target?.matches('a,button')) target.focus();
          else if (e.key === 'ArrowUp') input.focus();
        }}
      >
        <small class="muted">
          {[hit.kind, ...(hit.context || []).map((item) => item.title)].join(' / ')}
        </small>
        <div class="font-medium">{hit.title || hit.reference || hit.id}</div>
        {#if hit.snippet && hit.snippet !== hit.title}<p class="muted">
            {hit.snippet}
          </p>{/if}
      </a>
    {/each}
    {#if response.next_cursor}<button
        disabled={pending}
        onclick={() => search(query, response.next_cursor)}
      >
        More results
      </button>{/if}
  {/if}
</section>
