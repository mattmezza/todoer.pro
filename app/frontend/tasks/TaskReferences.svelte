<script>
  import EmptyState from '../EmptyState.svelte';
  import Loading from '../Loading.svelte';
  import { api } from '../api.js';
  import { refresh } from '../state.svelte.js';
  import { taskPath } from './task-actions.js';

  let { task, canWrite, onclose } = $props();
  let unresolved = $state(null);
  let backlinks = $state([]);
  let error = $state('');
  let busy = $state(false);
  let base = $derived(`/references/task/${encodeURIComponent(task.id)}`);

  $effect(() => {
    const path = base;
    error = '';
    unresolved = null;
    task.revision;
    const controller = new AbortController();
    Promise.all([
      api(`${path}/unresolved`, 'GET', undefined, {}, controller.signal),
      api(`${path}/backlinks`, 'GET', undefined, {}, controller.signal),
    ])
      .then(([items, links]) => {
        if (controller.signal.aborted) return;
        unresolved = items;
        backlinks = links;
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      });
    return () => controller.abort();
  });

  async function bindReference(item, choice) {
    if (!canWrite || busy) return;
    busy = true;
    error = '';
    try {
      await api(`${base}/bind`, 'POST', {
        revision: task.revision,
        occurrence: item.occurrence,
        target_kind: choice.kind,
        target_id: choice.id,
      });
      refresh();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<section class="task-references" aria-label="Task references">
  <div class="section-heading">
    <h2>References</h2>
    <button type="button" class="min-h-11" onclick={onclose}>Close references</button>
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if unresolved === null}
    {#if !error}<Loading kind="rows" count={2} label="Loading references" />{/if}
  {:else}
    <h3>Unresolved references</h3>
    <ul data-unresolved-references>
      {#each unresolved as item (item.occurrence)}
        <li>
          <p>{item.token} · occurrence {item.occurrence + 1}</p>
          {#each item.choices as choice (choice.id)}
            {#if canWrite}<button
                type="button"
                class="min-h-11"
                disabled={busy}
                onclick={() => bindReference(item, choice)}
              >
                Bind {choice.label} ({choice.context || choice.kind})
              </button>{/if}
          {:else}<p class="muted">No accessible match.</p>{/each}
        </li>
      {:else}<li>
          <EmptyState inline icon="link" title="No unresolved references." />
        </li>{/each}
    </ul>
    <h3>Backlinks</h3>
    <ul>
      {#each backlinks as link (`${link.source_kind}:${link.source_id}`)}
        <li>
          <a class="nav-link" href={taskPath(link.source_task_reference)}>
            {link.source_kind === 'comment' ? 'Comment' : 'Task'}
            {link.source_task_reference}
          </a>
        </li>
      {:else}<li>
          <EmptyState inline icon="link" title="No accessible backlinks." />
        </li>{/each}
    </ul>
  {/if}
</section>
