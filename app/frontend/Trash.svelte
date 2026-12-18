<script>
  import { api } from './api.js';
  import { appState, refresh, toast, navigate } from './state.svelte.js';
  let page = $derived(Math.max(1, Number(appState.url.searchParams.get('page')) || 1));
  let spaces = $derived(appState.url.searchParams.get('spaces') || '');
  let data = $state(null),
    error = $state(''),
    busy = $state(false);
  $effect(() => {
    appState.revision;
    const controller = new AbortController();
    error = '';
    api(
      '/trash/groups?' + new URLSearchParams({ page, spaces }),
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((value) => (data = value))
      .catch((e) => {
        if (!controller.signal.aborted) error = e.message;
      });
    return () => controller.abort();
  });
  async function restore(root) {
    busy = true;
    try {
      await api('/tasks/' + root.id + '/restore', 'POST', { revision: root.revision });
      toast('Task restored.');
      refresh();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }
</script>

<header class="planning-welcome"><h1>Trash</h1></header>
<div class="spa-filters">
  <label>
    Space <select
      value={spaces}
      onchange={(e) => navigate('/trash?spaces=' + encodeURIComponent(e.target.value))}
    >
      <option value="">All spaces</option>{#each appState.session.spaces as space}<option
          value={space.id}
        >
          {space.title}
        </option>{/each}
    </select>
  </label>
</div>
{#if error}<p role="alert">{error} <button onclick={refresh}>Retry</button></p>{/if}
{#if data}
  {#each data.groups as { root, tree } (root.id)}
    <article class="spa-line">
      <div>
        <strong>{root.title}</strong>
        {#if tree.length > 1}<details>
            <summary>{tree.length - 1} sub-tasks</summary>
            {#each tree as [task, depth]}{#if depth}<p>
                  {'– '.repeat(Math.min(6, depth))}{task.title}
                </p>{/if}{/each}
          </details>{/if}
      </div>
      <button disabled={busy} onclick={() => restore(root)}>Restore</button>
    </article>
  {:else}<p class="muted">Trash is empty.</p>{/each}
  <nav class="spa-filters">
    {#if page > 1}<a href={'/trash?' + new URLSearchParams({ page: page - 1, spaces })}>
        Previous
      </a>{/if}{#if data.more}<a
        href={'/trash?' + new URLSearchParams({ page: page + 1, spaces })}
      >
        Next
      </a>{/if}
  </nav>
{/if}
