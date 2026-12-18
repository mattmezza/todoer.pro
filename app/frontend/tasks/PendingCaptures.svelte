<script>
  import { onMount, untrack } from 'svelte';
  import { appState, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { removePendingCapture, syncCaptures } from './capture-queue.js';
  import { listPending } from './offline.js';

  let pending = $state([]);
  let syncing = $state(false);
  let account = $derived(appState.session?.account_id);
  let status = $state('');

  async function load() {
    const scope = account;
    const records = scope ? await listPending(scope).catch(() => []) : [];
    if (scope === account) {
      pending = records;
      return records.length;
    }
  }

  async function sync() {
    if (!account || syncing || !navigator.onLine) return;
    syncing = true;
    status = '';
    try {
      const result = await syncCaptures(account);
      status = result.errors[0]?.message || '';
    } catch (error) {
      status = error.message;
    } finally {
      syncing = false;
    }
  }

  async function discard(record) {
    if (
      !(await confirmAction('Discard this pending capture from this device?', {
        title: 'Discard capture?',
        acceptLabel: 'Discard',
      }))
    )
      return;
    try {
      await removePendingCapture(account, record.key);
    } catch (error) {
      toast(error.message);
    }
  }

  $effect(() => {
    if (account) {
      untrack(() => load().then((count) => count && sync()));
    } else {
      pending = [];
    }
  });

  onMount(() => {
    window.addEventListener('todoer:captures', load);
    return () => window.removeEventListener('todoer:captures', load);
  });
</script>

<svelte:window ononline={sync} />

{#if pending.length}
  <section id="pending-captures" aria-label="Pending captures">
    <p role="status">
      {pending.length}
      {pending.length === 1 ? 'capture' : 'captures'} saved on this device.
    </p>
    <ul>
      {#each pending as record (record.id)}
        <li>
          <span>{record.payload.tasks[0].title}</span>
          {#if record.status === 'needs_attention'}<span role="alert">
              {record.error}
            </span>{/if}
          <button
            type="button"
            class="min-h-11"
            onclick={() => discard(record)}
            aria-label={`Discard pending capture ${record.payload.tasks[0].title}`}
          >
            Discard
          </button>
        </li>
      {/each}
    </ul>
    <button type="button" id="retry-captures" disabled={syncing} onclick={sync}>
      {syncing ? 'Syncing…' : 'Sync pending captures'}
    </button>
    {#if status}<p role="alert">{status}</p>{/if}
  </section>
{/if}
