<script>
  import { api } from './api.js';
  import { appState, refresh, toast, navigate } from './state.svelte.js';
  import SpaceFilters from './SpaceFilters.svelte';
  import Icon from './Icon.svelte';
  import PageHeader from './PageHeader.svelte';
  import EmptyState from './EmptyState.svelte';
  import Loading from './Loading.svelte';
  let requestedPage = $derived(Number(appState.url.searchParams.get('page')));
  let page = $derived(
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
  );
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
  async function restore(root, count, location) {
    if (busy) return;
    busy = root.id;
    try {
      await api('/tasks/' + root.id + '/restore', 'POST', { revision: root.revision });
      toast(`Restored ${count === 1 ? 'task' : count + ' tasks'} to ${location}.`);
      if (page > 1 && data.groups.length === 1) navigate(href(page - 1, spaces), true);
      else refresh();
    } catch (e) {
      error = e.message;
    } finally {
      busy = '';
    }
  }
</script>

<PageHeader
  title="Trash"
  icon="trash"
  subtitle="Restore tasks to their original lists."
/>
<div class="stream-controls trash-controls">
  <SpaceFilters spaces={filters} all="/trash" link={toggleSpace} />
</div>
{#if error}<p role="alert" class="planning-filter-error">
    {error} <button type="button" onclick={refresh}>Retry</button>
  </p>{/if}
<section aria-label="Deleted tasks" aria-busy={loading} class="trash-results">
  {#if loading && !data}
    <Loading kind="rows" label="Loading deleted tasks" />
  {:else if data}
    {#each data.groups as group (group.root.id)}
      {@const { root, tree } = group}
      {@const children = tree.filter(([task]) => task.id !== root.id)}
      {@const location = [
        group.space && '@' + group.space,
        '#' + group.list,
        ...group.ancestors,
      ]
        .filter(Boolean)
        .join(' / ')}
      <article class="trash-group">
        <div class="trash-group-head">
          <span class="stream-row-icon"><Icon name="trash" size={18} /></span>
          <div class="trash-title">
            <h2
              class="priority-title wrap-anywhere"
              data-priority={group.priorities[root.id] ?? 3}
            >
              {root.title}
            </h2>
            <p class="trash-context">{location}</p>
          </div>
          {#if group.writable}
            <button
              type="button"
              class="restore stream-button"
              disabled={!!busy || group.blocked || loading}
              onclick={() => restore(root, tree.length, group.list)}
            >
              <Icon name="arrow-uturn-left" size={16} />
              {group.blocked
                ? 'Restore parent first'
                : busy === root.id
                  ? 'Restoring…'
                  : 'Restore'}
            </button>
          {:else}
            <span class="trash-permission">View only</span>
          {/if}
        </div>
        {#if children.length}
          <details class="trash-descendants" open>
            <summary>
              <Icon name="subtasks" size={15} /> Includes {children.length}
              {children.length === 1 ? 'subtask' : 'subtasks'}
            </summary>
            <ul class="trash-tree">
              {#each children as [task, depth] (task.id)}
                <li style:--depth={Math.min(depth, 8)}>
                  <span aria-hidden="true">↳</span>
                  <span
                    class="priority-title wrap-anywhere"
                    data-priority={group.priorities[task.id] ?? 3}
                  >
                    {task.title}
                  </span>
                </li>
              {/each}
            </ul>
          </details>
        {/if}
      </article>
    {:else}
      <EmptyState
        icon="trash"
        title="No deleted tasks"
        description={page > 1 || spaces
          ? 'No deleted tasks in this view.'
          : 'Deleted tasks will appear here.'}
      />
    {/each}
    {#if page > 1 || data.more}
      <nav class="trash-pagination" aria-label="Trash pages">
        {#if page > 1}<a class="stream-button" href={href(page - 1, spaces)}>
            <Icon name="back" size={16} />Previous
          </a>{/if}
        <span>Page {page}</span>
        {#if data.more}<a class="stream-button" href={href(page + 1, spaces)}>
            Next<Icon name="back" class="stream-next" size={16} />
          </a>{/if}
      </nav>
    {/if}
  {/if}
</section>
