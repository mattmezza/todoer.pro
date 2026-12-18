<script>
  import { confirmAction } from '../confirmation.svelte.js';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime, values } from './actions.svelte.js';

  let { screen } = $props();
  const { status, run } = settingsAction();
  const base = '/api/admin/ai';
  const welcome = '/api/admin/email';
  const modelFields = [
    ['input_micro_per_million', 'Input EUR / million tokens'],
    ['output_micro_per_million', 'Output EUR / million tokens'],
    ['cached_micro_per_million', 'Cached input EUR / million tokens'],
    ['daily_limit_micro', 'Daily limit (EUR)'],
  ];
  const financeFields = [
    ['usage_revenue_micro', 'Earned from AI usage'],
    ['conversion_revenue_micro', 'Fees retained from top-ups'],
    ['provider_cost_micro', 'AI provider costs'],
    ['payment_fees_micro', 'Stripe fees'],
    ['bad_debt_micro', 'Unpaid debt'],
    ['profit_micro', 'Profit'],
    ['topups_micro', 'Top-ups collected'],
    ['refunds_micro', 'Refunds'],
    ['net_cash_collected_micro', 'Money received after refunds'],
    ['paid_outstanding_micro', 'Unused purchased credits'],
    ['free_credits_issued_micro', 'Free credits issued'],
    ['free_credits_used_micro', 'Free credits used'],
    ['free_credits_remaining_micro', 'Free credits remaining'],
    ['free_inference_cost_micro', 'AI cost of free credits'],
  ];
  let query = $state('');
  let accounts = $state([]);
  let user = $state();
  let spend = $state();
  let requests = $state();
  let audit = $state();
  let finance = $state();
  let activePeriod = $state({ from: '', to: '' });
  let models = $state([]);
  let editing = $state('');
  let model = $state();
  let provider = $state();
  let email = $state();
  let reference = $state('');
  const referenceKey = $derived(
    'todoer:admin-credit-reference:' + appState.session?.account_id + ':' + screen,
  );

  const accountName = (row) =>
    [row.name, row.email, row.user_id].filter(Boolean).join(' · ');
  const money = (micro) =>
    micro == null ? 'Not available' : 'EUR ' + (micro / 1e6).toFixed(6);
  const micro = (value) => Math.round(Number(value) * 1e6);
  const bps = (value) => Math.round(Number(value) * 100);

  async function selectAccount(id) {
    const result = await api(base + '/users?limit=1&user_id=' + encodeURIComponent(id));
    user = result.users[0];
    spend = undefined;
  }
  async function loadRequests(after = '') {
    requests = await api(
      base + '/access-requests?limit=25&after=' + encodeURIComponent(after),
    );
  }
  async function loadAudit(after = '') {
    audit = await api(
      base + '/audit?limit=25' + (after ? '&after=' + encodeURIComponent(after) : ''),
    );
  }
  async function loadFinance({ from, to } = activePeriod, userId) {
    const params = new URLSearchParams();
    if (from) params.set('from', String(Date.parse(from + 'T00:00:00') / 1000));
    if (to) {
      const end = new Date(to + 'T00:00:00');
      end.setDate(end.getDate() + 1);
      params.set('to', String(end.getTime() / 1000));
    }
    if (userId) params.set('user_id', userId);
    return api(base + '/finance?' + params);
  }
  async function loadModels() {
    const [catalog, policy] = await Promise.all([
      api(base + '/models'),
      api(base + '/provider'),
    ]);
    models = catalog.models;
    provider = policy;
    model = models.find((row) => row.id === editing);
  }
  async function load() {
    if (screen === 'email') email = await api(welcome);
    if (screen === 'finance') finance = await loadFinance();
    if (screen === 'audit') await loadAudit();
    if (screen === 'models') await loadModels();
    if (screen === 'access') await loadRequests();
    if (user) await selectAccount(user.user_id);
  }
  onMount(() => {
    if (['credits', 'operations'].includes(screen)) {
      try {
        reference = sessionStorage.getItem(referenceKey) || '';
      } catch {
        /* Keep the reference in memory. */
      }
      reference ||= screen + '-' + crypto.randomUUID();
    }
    run(load);
  });

  function search(event) {
    event.preventDefault();
    run(async () => {
      accounts = (
        await api(base + '/users?q=' + encodeURIComponent(query.trim()) + '&limit=20')
      ).users;
    });
  }
  function updateUser(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    run(async () => {
      await api(base + '/users/' + encodeURIComponent(user.user_id), 'PUT', {
        managed_ai_allowed: !!form.managed_ai_allowed,
        byok_allowed: !!form.byok_allowed,
        decision: form.decision || null,
        daily_limit_micro: form.daily_limit === '' ? null : micro(form.daily_limit),
        reason: form.reason,
        revision: user.revision,
      });
      await load();
    }, 'User access updated.');
  }
  async function billing(event) {
    event.preventDefault();
    const account = user;
    const form = values(event.currentTarget);
    if (
      form.forgive_debt &&
      !(await confirmAction('Record a write-off for this account’s outstanding debt?'))
    )
      return;
    run(async () => {
      await api(
        '/api/admin/billing/users/' + encodeURIComponent(account.user_id),
        'PUT',
        {
          blocked: !!form.blocked,
          forgive_debt: !!form.forgive_debt,
          reason: form.reason,
        },
      );
      await selectAccount(account.user_id);
    }, 'Billing restriction saved.');
  }
  async function adjust(event) {
    event.preventDefault();
    const element = event.currentTarget;
    const account = user;
    const form = values(element);
    if (
      !account ||
      !(await confirmAction(
        (screen === 'credits' ? 'Grant' : 'Adjust') +
          ' ' +
          money(micro(form.amount)) +
          ' for ' +
          accountName(account) +
          '?',
      ))
    )
      return;
    run(
      async () => {
        try {
          sessionStorage.setItem(referenceKey, reference);
        } catch {
          /* Keep the reference in memory. */
        }
        await api(base + (screen === 'credits' ? '/grants' : '/adjustments'), 'POST', {
          user_id: account.user_id,
          amount_micro: micro(form.amount),
          reason: form.reason,
          reference,
        });
        try {
          sessionStorage.removeItem(referenceKey);
        } catch {
          /* Keep the reference in memory. */
        }
        element.reset();
        reference = screen + '-' + crypto.randomUUID();
      },
      screen === 'credits' ? 'Free credits granted.' : 'Credit adjustment recorded.',
    );
  }
  function addModel(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    run(async () => {
      await api(base + '/models', 'POST', { id: form.id.trim(), name: form.name.trim() });
      editing = form.id.trim();
      await loadModels();
    }, 'Model added.');
  }
  function saveModel(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    run(async () => {
      await api(base + '/models', 'PUT', {
        id: model.id,
        version: model.version,
        name: form.name,
        enabled: !!form.enabled,
        classify: !!form.classify,
        draft: !!form.draft,
        margin_bps: bps(form.margin),
        ...Object.fromEntries(modelFields.map(([key]) => [key, micro(form[key])])),
      });
      await loadModels();
    }, 'Model updated.');
  }
  function saveProvider(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    run(async () => {
      await api(base + '/provider', 'PUT', {
        version: provider.version,
        enabled: !!form.enabled,
        margin_bps: bps(form.margin),
        usd_eur_ppm: micro(form.rate),
        daily_limit_micro: micro(form.limit),
      });
      await loadModels();
    }, 'Provider controls saved.');
  }
  async function reconcile(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    if (
      await confirmAction('Reconcile this purchase with the specified Stripe payment?')
    ) {
      run(
        () => api('/api/admin/billing/reconcile', 'POST', form),
        'Payment reconciliation recorded.',
      );
    }
  }
</script>

<section class="ai-billing-panel" data-admin-screen={screen}>
  <button
    type="button"
    class="secondary ai-refresh"
    disabled={status.busy}
    onclick={() => run(load)}
  >
    Refresh
  </button>
  <Feedback {status} />
  {#if screen === 'email' && email}
    <section class="settings-preference-card">
      <h2>SMTP diagnostics</h2>
      <p>{email.status}</p>
      {#if email.sender}<p>Sender {email.sender}</p>{/if}
      {#if email.recipient}<p>Recipient {email.recipient}</p>{/if}
      <button
        class="primary"
        disabled={!email.enabled || status.busy}
        onclick={() =>
          run(async () => {
            const value = await api(welcome + '/test', 'POST', {});
            status.message = value.message;
          })}
      >
        Send test email
      </button>
    </section>
  {:else if screen === 'finance'}
    <section class="settings-preference-card">
      <h2>AI finance</h2>
      <form
        onsubmit={(event) => {
          event.preventDefault();
          const period = values(event.currentTarget);
          run(async () => {
            finance = await loadFinance(period);
            activePeriod = period;
          });
        }}
      >
        <label>
          From<input name="from" type="date" value={activePeriod.from} />
        </label><label>
          Through<input name="to" type="date" value={activePeriod.to} />
        </label><button class="secondary" disabled={status.busy}>Apply period</button>
      </form>
      {#if finance}
        <dl class="ai-finance-rows">
          {#each financeFields as [key, label] (key)}<div>
              <dt>{label}</dt>
              <dd>{money(finance[key])}</dd>
            </div>{/each}
        </dl>
        <p>
          Profit margin {finance.margin_bps == null
            ? 'not available'
            : (finance.margin_bps / 100).toFixed(2) + '%'}. {finance.byok_calls || 0} requests
          used account OpenRouter keys.
        </p>
        <h3>By model</h3>
        <div class="ai-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Model / provider</th><th>Revenue</th><th>Cost</th><th>
                  Contribution
                </th><th>Free credits used</th><th>Cost of free credits</th>
              </tr>
            </thead><tbody>
              {#each finance.models || [] as row}<tr>
                  <td>
                    {row.model_id || row.id} / {row.provider || 'Unknown provider'}
                  </td><td>{money(row.usage_revenue_micro)}</td><td>
                    {money(row.provider_cost_micro)}
                  </td><td>{money(row.contribution_micro)}</td><td>
                    {money(row.free_credits_used_micro)}
                  </td><td>{money(row.free_inference_cost_micro)}</td>
                </tr>{:else}<tr><td colspan="6">No model usage yet.</td></tr>{/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  {:else if screen === 'audit' && audit}
    <section class="settings-preference-card">
      <h2>AI and billing audit history</h2>
      {#each audit.entries as entry (entry.id)}<article>
          <h3>{entry.action}</h3>
          <p>{dateTime(entry.created_at)} · {entry.target}</p>
          <p>{entry.reason}</p>
        </article>{:else}<p>No audit events yet.</p>{/each}
      {#if audit.next_cursor}<button
          type="button"
          class="secondary"
          disabled={status.busy}
          onclick={() => run(() => loadAudit(audit.next_cursor))}
        >
          Next page
        </button>{/if}
    </section>
  {:else if screen === 'models'}
    <section class="settings-preference-card">
      <h2>Model catalog</h2>
      <details>
        <summary>Add model</summary>
        <form onsubmit={addModel}>
          <label>
            OpenRouter model ID<input name="id" placeholder="provider/model" required />
          </label><label>Display name<input name="name" required /></label><button
            class="primary"
            disabled={status.busy}
          >
            Add model
          </button>
        </form>
      </details>
      <label>
        Model to edit<select
          bind:value={editing}
          onchange={(event) => {
            model = models.find((row) => row.id === event.currentTarget.value);
          }}
        >
          <option value="">Choose a model</option>{#each models as row (row.id)}<option
              value={row.id}
            >
              {row.name} · {row.enabled ? 'Enabled' : 'Disabled'}
            </option>{/each}
        </select>
      </label>
      {#if model}{#key model}
          <form onsubmit={saveModel}>
            <label>Display name<input name="name" value={model.name} required /></label>
            <label class="settings-check">
              <input name="enabled" type="checkbox" checked={model.enabled} />Enabled
            </label>
            <label class="settings-check">
              <input
                name="classify"
                type="checkbox"
                checked={model.classify}
              />Classification
            </label>
            <label class="settings-check">
              <input name="draft" type="checkbox" checked={model.draft} />Task drafts
            </label>
            {#each modelFields as [key, label] (key)}<label>
                {label}<input
                  name={key}
                  type="number"
                  value={model[key] / 1e6}
                  min="0"
                  step="0.000001"
                  required
                />
              </label>{/each}
            <label>
              Margin (%)<input
                name="margin"
                type="number"
                value={model.margin_bps / 100}
                min="0"
                step="0.01"
                required
              />
            </label>
            <button class="primary" disabled={status.busy}>Save model</button>
            <button
              type="button"
              class="secondary"
              disabled={status.busy}
              onclick={async () => {
                if (await confirmAction('Remove ' + model.name + ' from the catalog?'))
                  run(async () => {
                    await api(base + '/models', 'DELETE', {
                      id: model.id,
                      version: model.version,
                    });
                    editing = '';
                    await loadModels();
                  }, 'Model removed.');
              }}
            >
              Remove model
            </button>
          </form>
        {/key}{/if}
    </section>
    {#if provider}{#key provider}
        <section class="settings-preference-card">
          <h2>Provider controls</h2>
          <form onsubmit={saveProvider}>
            <label class="settings-check">
              <input name="enabled" type="checkbox" checked={provider.enabled} />Enable
              built-in AI on this instance
            </label>
            <label>
              Margin (%)<input
                name="margin"
                type="number"
                value={provider.margin_bps / 100}
                min="0"
                step="0.01"
                required
              />
            </label>
            <label>
              USD to EUR rate<input
                name="rate"
                type="number"
                value={provider.usd_eur_ppm / 1e6}
                min="0.000001"
                step="0.000001"
                required
              />
            </label>
            <label>
              Daily limit (EUR)<input
                name="limit"
                type="number"
                value={provider.daily_limit_micro / 1e6}
                min="0"
                step="0.000001"
                required
              />
            </label>
            <button class="primary" disabled={status.busy}>Save provider controls</button>
          </form>
        </section>
      {/key}{/if}
  {:else if ['access', 'credits', 'operations'].includes(screen)}
    {#if requests}
      <section class="settings-preference-card">
        <h2>Access requests</h2>
        <ul>
          {#each requests.requests as row (row.user_id)}<li>
              {accountName(row)} · {row.state}
              <button
                type="button"
                class="secondary"
                disabled={status.busy}
                onclick={() => run(() => selectAccount(row.user_id))}
              >
                Review request
              </button>
            </li>{:else}<li>No pending access requests.</li>{/each}
        </ul>
        {#if requests.next_cursor}<button
            type="button"
            class="secondary"
            disabled={status.busy}
            onclick={() => run(() => loadRequests(requests.next_cursor))}
          >
            Next page
          </button>{/if}
      </section>
    {/if}
    <section class="settings-preference-card">
      <h2>Account</h2>
      <form onsubmit={search}>
        <label>
          Find an account<input
            type="search"
            bind:value={query}
            placeholder="Name, email or account ID"
            required
          />
        </label><button class="secondary" disabled={status.busy}>Search accounts</button>
      </form>
      {#if accounts.length}<ul>
          {#each accounts as account (account.user_id)}<li>
              <button
                type="button"
                class="secondary"
                disabled={status.busy}
                onclick={() => run(() => selectAccount(account.user_id))}
              >
                {accountName(account)}
              </button>
            </li>{/each}
        </ul>{/if}
      {#if user}<p>Selected {accountName(user)}</p>{/if}
      {#if user && screen === 'access'}{#key user}
          <form onsubmit={updateUser}>
            <label class="settings-check">
              <input
                name="managed_ai_allowed"
                type="checkbox"
                checked={user.managed_ai_allowed}
              />Allow Todoer credits
            </label>
            <label class="settings-check">
              <input
                name="byok_allowed"
                type="checkbox"
                checked={user.byok_allowed}
              />Allow OpenRouter key
            </label>
            <label>
              Daily limit (EUR)<input
                name="daily_limit"
                type="number"
                min="0"
                step="0.000001"
                value={user.daily_limit_micro / 1e6}
              />
            </label>
            <label>
              Access decision<select name="decision">
                <option value="">Leave request unchanged</option><option value="approved">
                  Approve request
                </option><option value="denied">Deny request</option>
                <option value="revoked">Revoke access</option>
              </select>
            </label>
            <label>Reason<input name="reason" maxlength="500" required /></label><button
              class="primary"
              disabled={status.busy}
            >
              Save account access
            </button>
          </form>
          <button
            type="button"
            class="secondary"
            disabled={status.busy}
            onclick={() =>
              run(async () => {
                spend = await loadFinance(activePeriod, user.user_id);
              })}
          >
            Review account spend
          </button>
          {#if spend}<p>
              Usage revenue {money(spend.usage_revenue_micro)} · Provider costs {money(
                spend.provider_cost_micro,
              )} · Profit {money(spend.profit_micro)}
            </p>{/if}
          <form onsubmit={billing}>
            <p>Unpaid debt {money(user.debt_micro)}.</p>
            <label class="settings-check">
              <input name="blocked" type="checkbox" checked={user.billing_blocked} />Block
              billing
            </label>
            <label class="settings-check">
              <input name="forgive_debt" type="checkbox" />Forgive outstanding debt and
              record a write-off
            </label>
            <label>
              Billing action reason<input name="reason" maxlength="500" required />
            </label><button class="secondary" disabled={status.busy}>
              Save billing restriction
            </button>
          </form>
        {/key}{:else if screen !== 'access'}
        <form onsubmit={adjust}>
          <label>
            {screen === 'credits' ? 'Free credit amount (EUR)' : 'Adjustment (EUR)'}<input
              name="amount"
              type="number"
              min={screen === 'credits' ? 0.000001 : -1000}
              max="1000"
              step="0.000001"
              required
            />
          </label>
          <label>
            Reference<input name="reference" bind:value={reference} required />
          </label>
          <label>Reason<input name="reason" maxlength="500" required /></label>
          <button class="primary" disabled={status.busy || !user}>
            {screen === 'credits' ? 'Grant free credits' : 'Record adjustment'}
          </button>
        </form>
      {/if}
    </section>
    {#if screen === 'operations'}
      <section class="settings-preference-card">
        <h2>Reconcile a Stripe payment</h2>
        <form onsubmit={reconcile}>
          <label>Purchase ID<input name="purchase_id" required /></label><label>
            Stripe payment intent ID<input name="payment_intent_id" required />
          </label><label>
            Reason<input name="reason" maxlength="500" required />
          </label><button class="secondary" disabled={status.busy}>
            Reconcile payment
          </button>
        </form>
      </section>
      <section class="settings-preference-card">
        <h2>Service operations</h2>
        <button
          type="button"
          class="secondary"
          disabled={status.busy}
          onclick={async () => {
            if (await confirmAction('Release expired AI holds?'))
              run(async () => {
                const value = await api(base + '/reconcile', 'POST', {});
                status.message = 'Released ' + value.released + ' expired holds.';
              });
          }}
        >
          Reconcile stale holds
        </button>
        <button
          type="button"
          class="secondary"
          disabled={status.busy}
          onclick={async () => {
            if (await confirmAction('Rotate encryption for stored OpenRouter keys?'))
              run(async () => {
                const value = await api(base + '/keys/rotate', 'POST', {});
                status.message = 'Keys rotated: ' + value.rotated;
              });
          }}
        >
          Rotate OpenRouter keys
        </button>
      </section>
    {/if}
  {/if}
</section>
