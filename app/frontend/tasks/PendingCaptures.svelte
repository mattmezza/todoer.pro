<script>
  import { appState, capture, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { removePendingCapture, syncCaptures } from './capture-queue.js';

  let syncing = $state(false);
  let account = $derived(appState.session?.account_id);
  let pending = $derived(
    appState.pendingCaptures.filter(
      (record) =>
        record.scope === account &&
        (!saving(record) || !appState.visibleCaptureRows[record.key]),
    ),
  );
  let canSync = $derived(
    pending.some((record) => record.status === 'pending' && !saving(record)),
  );
  let status = $state('');

  function saving(record) {
    return (
      appState.captureSyncing &&
      appState.online &&
      record.status === 'pending' &&
      !record.error
    );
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
</script>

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
            </span>
            <button
              type="button"
              class="min-h-11"
              onclick={() =>
                capture({
                  listId: record.payload.list_id,
                  sectionId: record.payload.section_id,
                  parentId: record.payload.tasks[0].parent_id,
                  retryRecord: record,
                })}
            >
              Edit and retry
            </button>
          {/if}
          {#if saving(record)}
            <small>Saving…</small>
          {:else}
            <button
              type="button"
              class="min-h-11"
              onclick={() => discard(record)}
              aria-label={`Discard pending capture ${record.payload.tasks[0].title}`}
            >
              Discard
            </button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if canSync}
      <button type="button" id="retry-captures" disabled={syncing} onclick={sync}>
        {syncing ? 'Syncing…' : 'Sync pending captures'}
      </button>
    {/if}
    {#if status}<p role="alert">{status}</p>{/if}
  </section>
{/if}
