<script>
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime } from './actions.svelte.js';

  const { status, run } = settingsAction();
  const base = '/api/account/ai/usage';
  let funding = $state('');
  let filter = $state('');
  let before = $state('');
  let page = $state();
  const params = (cursor) => {
    const query = new URLSearchParams({ limit: '50' });
    if (funding) query.set('funding', funding);
    if (filter) query.set('status', filter);
    if (cursor) query.set('before', cursor);
    return query;
  };
  function load(cursor = before) {
    run(async () => {
      page = await api(base + '?' + params(cursor));
      before = cursor;
    });
  }
  onMount(() => {
    load();
  });
  const money = (micro, currency = 'EUR') =>
    micro == null ? 'Unknown' : currency + ' ' + (micro / 1e6).toFixed(6);
</script>

<section class="ai-billing-panel">
  <form
    class="settings-preference-card"
    data-usage-filter
    onsubmit={(event) => {
      event.preventDefault();
      load('');
    }}
  >
    <label>
      Funding<select name="funding" bind:value={funding}>
        <option value="">All</option><option value="credits">
          Todoer credits
        </option><option value="byok">BYOK</option>
      </select>
    </label>
    <label>
      Status<select name="status" bind:value={filter}>
        <option value="">All</option><option value="settled">Settled</option><option
          value="failed"
        >
          Failed
        </option><option value="unknown">Pending reconciliation</option>
      </select>
    </label>
    <button class="secondary" disabled={status.busy}>Apply filters</button>
  </form>
  <div class="ai-preset-row">
    <button type="button" class="secondary" disabled={status.busy} onclick={() => load()}>
      Refresh
    </button>
    {#if page}<a
        class="secondary"
        download="todoer-ai-usage.csv"
        href={base + '?' + params(before) + '&format=csv'}
      >
        Export this page as CSV
      </a>{/if}
    {#if before}<button
        type="button"
        class="secondary"
        disabled={status.busy}
        onclick={() => load('')}
      >
        First page
      </button>{/if}
    {#if page?.next_before && page.operations.length === 50}<button
        type="button"
        class="secondary"
        disabled={status.busy}
        onclick={() => load(page.next_before)}
      >
        Next page
      </button>{/if}
  </div>
  <Feedback {status} />
  {#if page}
    <div class="settings-preference-card ai-table-scroll">
      <table>
        <thead>
          <tr>
            <th>Time</th><th>Feature</th><th>Funding</th><th>Model / provider</th><th>
              Input / output tokens
            </th><th>Credit use / paid charge</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          {#each page.operations as row (row.id)}
            <tr>
              <td>{dateTime(row.created_at)}</td><td>{row.kind}</td><td>
                {row.funding === 'byok' ? 'BYOK' : 'Todoer credits'}
              </td><td>
                {row.actual_model || row.model_id || 'Unknown model'} / {row.provider ||
                  'Unknown provider'}
              </td><td>
                {row.input_tokens ?? '?'} / {row.output_tokens ??
                  '?'}{#if row.cached_tokens != null}<br />Cached {row.cached_tokens}{/if}{#if row.reasoning_tokens != null}<br
                  />Reasoning {row.reasoning_tokens}{/if}
              </td>
              <td>
                {#if row.funding === 'byok'}Todoer {money(0)}<br />OpenRouter {money(
                    row.byok_cost_micro_usd,
                    'USD',
                  )}{:else}Used {money(row.credit_debit_micro, row.currency)}<br />Free {money(
                    row.free_credit_micro,
                    row.currency,
                  )}<br />Paid {money(row.customer_micro, row.currency)}{/if}
              </td><td>{row.status}</td>
            </tr>
          {:else}<tr><td colspan="7">No matching AI transactions.</td></tr>{/each}
        </tbody>
      </table>
      <p class="muted">Unknown token counts and charges are marked separately.</p>
    </div>
  {/if}
  <nav class="ai-related-links" aria-label="Related settings">
    <a href="/settings/billing">Billing →</a><a href="/settings/ai">AI settings →</a>
  </nav>
</section>
