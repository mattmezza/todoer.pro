<script>
  import { api } from './api.js';
  import { appState, refresh, toast, navigate } from './state.svelte.js';
  import SpaceFilters from './SpaceFilters.svelte';
  import EmptyState from './EmptyState.svelte';
  import Loading from './Loading.svelte';
  let page = $derived(Math.max(1, Number(appState.url.searchParams.get('page')) || 1));
  let spaces = $derived(appState.url.searchParams.get('spaces') || '');
  let selected = $derived(new Set(spaces.split(',').filter(Boolean)));
  let filters = $derived(
    appState.session.spaces.map((space) => ({
      ...space,
      id: space.reference,
      selected: selected.has(space.reference),
    })),
  );
  let data = $state(null),
    error = $state(''),
    busy = $state(''),
    loading = $state(true);
  const href = (page, spaces) => '/trash?' + new URLSearchParams({ page, spaces });
  function toggleSpace(id) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    return href(1, [...next].join(','));
  }
  $effect(() => {
    appState.revision;
    const controller = new AbortController();
    error = '';
    loading = true;
    api(
      '/trash/groups?' +
        new URLSearchParams({
          page,
          spaces: [...selected]
            .map(
              (ref) =>
                appState.session.spaces.find((s) => s.reference === ref)?.id || ref,
            )
            .join(','),
        }),
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((value) => {
        if (!controller.signal.aborted) data = value;
      })
      .catch((e) => {
        if (!controller.signal.aborted) error = e.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    return () => controller.abort();
  });
  async function restore(root) {
    busy = root.id;
    try {
      await api('/tasks/' + root.id + '/restore', 'POST', { revision: root.revision });
      toast('Task restored.');
      if (page > 1 && data.groups.length === 1) navigate(href(page - 1, spaces), true);
      else refresh();
    } catch (e) {
      error = e.message;
    } finally {
      busy = '';
    }
  }
</script>

<header class="planning-welcome">
  <h1>Trash</h1>
  <p class="planning-intro">Restore deleted tasks when you need them again.</p>
</header>
<SpaceFilters spaces={filters} all="/trash" link={toggleSpace} />
{#if error}<p role="alert">{error} <button onclick={refresh}>Retry</button></p>{/if}
<section aria-label="Deleted tasks" aria-busy={loading} class="trash-results">
  {#if loading && !data}
    <Loading kind="rows" label="Loading deleted tasks" />
  {:else if data}
    {#each data.groups as group (group.root.id)}
      {@const { root, tree } = group}
      <article class="trash-group">
        <div class="trash-group-head">
          <p class="trash-context">
            {[group.space && '@' + group.space, '#' + group.list, ...group.ancestors]
              .filter(Boolean)
              .join(' / ')}
          </p>
          {#if group.writable}
            <button
              class="restore"
              disabled={!!busy || group.blocked || loading}
              onclick={() => restore(root)}
            >
              {group.blocked
                ? 'Restore parent first'
                : busy === root.id
                  ? 'Restoring…'
                  : 'Restore'}
            </button>
          {/if}
        </div>
        <ul class="trash-tree">
          {#each tree as [task, depth] (task.id)}
            <li style:--depth={Math.min(depth, 8)}>
              <span aria-hidden="true">{depth ? '↳' : ''}</span>
              <span
                class="priority-title wrap-anywhere"
                data-priority={group.priorities[task.id] ?? 3}
              >
                {task.title}
              </span>
            </li>
          {/each}
        </ul>
        <p class="trash-summary">
          {tree.length}
          {tree.length === 1 ? 'task' : 'tasks'} · Restores to the original location
        </p>
      </article>
    {:else}
      <EmptyState
        icon="trash"
        title="All clear."
        description={page > 1 || spaces
          ? 'No deleted tasks in this view.'
          : 'Deleted tasks will appear here.'}
      />
    {/each}
    {#if page > 1 || data.more}
      <nav class="trash-pagination" aria-label="Trash pages">
        {#if page > 1}<a href={href(page - 1, spaces)}>← Previous</a>{/if}
        <span>Page {page}</span>
        {#if data.more}<a href={href(page + 1, spaces)}>Next →</a>{/if}
      </nav>
    {/if}
  {/if}
</section>
