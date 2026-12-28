<script>
  import EmptyState from '../EmptyState.svelte';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime } from './actions.svelte.js';

  const { status, run } = settingsAction();
  const filters = [
    ['', 'All deliveries'],
    ['failed', 'Needs attention'],
    ['pending', 'Waiting'],
    ['leased', 'Sending'],
    ['dead', 'Stopped'],
    ['cancelled', 'Cancelled'],
    ['delivered', 'Delivered reminders'],
    ['sent', 'Sent'],
  ];
  const titles = {
    daily: 'Daily summary',
    weekly: 'Weekly summary',
    reminder: 'Task reminder',
    invitation: 'Sharing invitation',
  };
  const channels = { email: 'Email', push: 'Push notification', in_app: 'In app' };
  const reasons = {
    subscription_expired: 'A browser subscription expired. Enable it again in Devices.',
    provider_temporarily_unavailable: 'The delivery service was temporarily unavailable.',
    provider_rejected_delivery: 'The delivery service rejected the last attempt.',
    retry_exhausted: 'The retry limit was reached.',
    device_delivery_failed: 'One or more devices could not be reached.',
  };
  let filter = $state('');
  let activeFilter = $state('');
  let cursor = $state('');
  let page = $state();
  function load(next = cursor, choice = activeFilter) {
    run(async () => {
      const params = new URLSearchParams();
      if (next) params.set('cursor', next);
      if (choice) params.set('status', choice);
      params.set('limit', appState.url.searchParams.get('limit') || '25');
      page = await api('/jobs?' + params);
      cursor = next;
      activeFilter = choice;
    });
  }
  onMount(() => {
    filter = appState.url.searchParams.get('status') || '';
    load(appState.url.searchParams.get('cursor') || '', filter);
  });
</script>

<form
  class="settings-preference-card delivery-toolbar"
  onsubmit={(event) => {
    event.preventDefault();
    load('', filter);
  }}
>
  <label>
    Show<select bind:value={filter}>
      {#each filters as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
  </label>
  <button class="secondary" disabled={status.busy}>Apply filter</button>
  <button
    type="button"
    class="delivery-refresh"
    disabled={status.busy}
    onclick={() => load()}
  >
    Refresh
  </button>
</form>
<Feedback {status} />
{#if page}
  <div class="delivery-list">
    {#each page.items as row (row.source + row.id)}
      <article class="settings-preference-card delivery-entry">
        <header>
          <div>
            <h2>{titles[row.kind] || row.kind.replaceAll('_', ' ')}</h2>
            <span class="muted">{channels[row.channel] || row.channel}</span>
          </div>
          <span class="delivery-badge">
            {filters.find(([id]) => id === row.status)?.[1] || row.status}
          </span>
        </header>
        {#if row.failure_code}<p>
            {reasons[row.failure_code] || 'The last attempt could not be confirmed.'}
          </p>{/if}
        {#if row.status === 'pending'}<p>
            Next eligible attempt {dateTime(row.available_at)}
          </p>{/if}
        {#if row.channel === 'push'}<div class="device-delivery-counts">
            <span>{row.devices_pending} waiting</span><span>
              {row.devices_sent} sent
            </span><span>{row.devices_dead} stopped</span>
          </div>{/if}
        <details class="delivery-details">
          <summary>Delivery details</summary>
          <dl>
            <div>
              <dt>Attempts</dt>
              <dd>{row.attempts}</dd>
            </div>
            <div>
              <dt>Available since</dt>
              <dd>{dateTime(row.available_at)}</dd>
            </div>
            {#if row.lease_until}<div>
                <dt>Processing window ends</dt>
                <dd>{dateTime(row.lease_until)}</dd>
              </div>{/if}
            <div>
              <dt>Reference</dt>
              <dd><code>{row.source} / {row.id}</code></dd>
            </div>
          </dl>
        </details>
      </article>
    {:else}<section class="settings-preference-card settings-empty delivery-empty">
        <EmptyState
          icon="paper-plane"
          title={activeFilter ? 'No matching deliveries' : 'Nothing to send yet'}
          description="Reminders, summaries, and invitations appear here when there’s something to send."
        />
      </section>{/each}
  </div>
  {#if cursor || page.next_cursor}<nav
      class="delivery-pagination"
      aria-label="Delivery pages"
    >
      {#if cursor}<button type="button" disabled={status.busy} onclick={() => load('')}>
          Back to first page
        </button>{/if}
      {#if page.next_cursor}<button
          type="button"
          disabled={status.busy}
          onclick={() => load(page.next_cursor)}
        >
          Next page
        </button>{/if}
    </nav>{/if}
{/if}
