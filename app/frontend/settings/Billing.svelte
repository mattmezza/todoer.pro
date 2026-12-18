<script>
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState, toast } from '../state.svelte.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime, values } from './actions.svelte.js';

  const { status, run } = settingsAction();
  const base = '/api/account/billing';
  let billing = $state();
  let amount = $state(10);
  let currency = $state('EUR');
  let autoAmount = $state(10);
  let returnMessage = $state('');
  let confirmed = $state(false);
  let attempt;
  let timer;
  let checks = 0;
  let active = true;
  const purchase = $derived(appState.url.searchParams.get('purchase'));
  const storageKey = $derived('todoer:checkout:' + appState.session?.account_id);
  const money = (amount, unit = 'EUR', scale = 1e6) =>
    amount == null
      ? '—'
      : new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: unit.toUpperCase(),
          maximumFractionDigits: scale === 100 ? 2 : 6,
        }).format(amount / scale);
  const minor = (value) => Math.round(Number(value) * 100);

  function quote(amountMinor, code) {
    const config = billing?.currencies.find((item) => item.code === code);
    if (!config || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null;
    const gross = (BigInt(amountMinor) * 10000000000n) / BigInt(config.eur_rate_micros);
    const payment =
      (gross * BigInt(config.payment_fee_bps || 0) + 9999n) / 10000n +
      BigInt(config.payment_fee_fixed_micro || 0);
    const forex = code === 'EUR' ? 0n : (gross + 99n) / 100n;
    return {
      payment: Number(payment),
      forex: Number(forex),
      credit: Number(gross - payment - forex),
    };
  }
  const manualQuote = $derived(quote(minor(amount), currency));
  const autoQuote = $derived(quote(minor(autoAmount), 'EUR'));

  const pauses = {
    fee_policy_changed:
      'Processing fees changed. Review the credits below and enable again.',
    payment_dispute: 'A payment dispute needs review.',
    payment_failed: 'Your last payment failed.',
    payment_unknown: 'Your last payment is still being verified.',
    ai_unavailable: 'Managed AI is unavailable for your account.',
    global_ai_disabled: 'Built-in AI is paused for this instance.',
    billing_review: 'Your billing account needs administrator review.',
    authentication_required:
      'Complete a manual top-up with payment-method saving checked, then re-enable auto-top-up.',
    auth_required:
      'Complete a manual top-up with payment-method saving checked, then re-enable auto-top-up.',
    byok_enabled: 'Your own OpenRouter key is active.',
    ai_disabled: 'Your personal AI switch is off.',
  };

  function checkPurchase() {
    if (!purchase || confirmed || !active) return;
    const row = billing.purchases.find((item) => item.id === purchase);
    if (row?.status === 'paid') {
      confirmed = true;
      returnMessage =
        'Purchase successful. ' + money(row.credit_micro) + ' in credits added.';
      toast(returnMessage);
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* In-memory appState still works. */
      }
      attempt = undefined;
      const url = new URL(location.href);
      url.searchParams.delete('purchase');
      history.replaceState(history.state, '', url);
    } else if (
      row &&
      ['failed', 'refunded', 'disputed', 'requires_action'].includes(row.status)
    ) {
      returnMessage = 'This purchase is not confirmed. Check its status below.';
    } else if (checks < 12) {
      returnMessage = 'We’re confirming your payment and updating your credits…';
      clearTimeout(timer);
      timer = setTimeout(async () => {
        checks += 1;
        try {
          billing = await api(base);
          checkPurchase();
        } catch {
          returnMessage =
            'Payment status could not be refreshed. Select Refresh billing.';
        }
      }, 3000);
    } else
      returnMessage =
        'Your payment is still being verified. Refresh billing to check again.';
  }
  async function load() {
    billing = await api(base);
    autoAmount = billing.auto_topup.amount_minor / 100;
    checkPurchase();
  }
  onMount(() => {
    try {
      attempt = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    } catch {
      /* Start with a new attempt. */
    }
    run(load);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });

  function topup(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    const payload = {
      amount_minor: minor(amount),
      currency,
      save_for_auto_topup: !!form.save_for_auto_topup,
    };
    const fingerprint = JSON.stringify(payload);
    run(async () => {
      if (!attempt || attempt.fingerprint !== fingerprint)
        attempt = { fingerprint, key: crypto.randomUUID() };
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(attempt));
      } catch {
        /* Keep the in-memory idempotency key. */
      }
      const result = await api(base + '/topups', 'POST', {
        ...payload,
        quoted_credit_micro: manualQuote?.credit,
        idempotency_key: attempt.key,
      });
      if (!result.checkout_url) {
        await load();
        status.message = 'Payment status: ' + result.status;
        return;
      }
      const target = new URL(result.checkout_url);
      if (
        target.protocol !== 'https:' ||
        target.hostname !== 'checkout.stripe.com' ||
        target.username ||
        target.password
      )
        throw Error('Stripe Checkout returned an invalid link.');
      location.assign(target.href);
    });
  }
  function autoTopup(event) {
    event.preventDefault();
    const form = values(event.currentTarget);
    run(async () => {
      await api(base + '/auto-topup', 'PUT', {
        enabled: !!form.enabled,
        amount_minor: minor(autoAmount),
        quoted_credit_micro: autoQuote?.credit,
        threshold_minor: minor(form.threshold),
        monthly_cap_minor: minor(form.monthly_cap),
        cooldown_seconds: Number(form.cooldown_hours) * 3600,
        consent: !!form.consent,
      });
      await load();
    }, 'Auto-top-up settings saved.');
  }
</script>

<section class="ai-billing-panel">
  <Feedback {status} />
  {#if returnMessage}<p
      role="status"
      class="purchase-return"
      class:is-success={confirmed}
    >
      {returnMessage}
    </p>{/if}
  {#if billing}
    <section class="settings-preference-card">
      <h2>AI credit balance</h2>
      <p>Available to spend <strong>{money(billing.wallet.available_micro)}</strong></p>
      <p>
        Purchased {money(billing.wallet.paid_micro)} · Free {money(
          billing.wallet.free_micro,
        )}
      </p>
      {#if billing.wallet.held_micro > 0}<p>
          {money(billing.wallet.held_micro)} set aside for AI requests in progress.
        </p>{/if}
    </section>
    <section class="settings-preference-card">
      <h2>Buy credits</h2>
      {#if !billing.enabled}<p>
          Credit purchases are unavailable on this installation.
        </p>{/if}
      <form onsubmit={topup}>
        <label>
          Currency<select bind:value={currency}>
            {#each billing.currencies as item (item.code)}<option value={item.code}>
                {item.code}
              </option>{/each}
          </select>
        </label>
        <label>
          Top-up amount<input
            type="number"
            min="1"
            max="10000"
            step="0.01"
            bind:value={amount}
            required
          />
        </label>
        <div class="ai-preset-row">
          {#each [5, 10, 20, 50] as preset (preset)}<button
              type="button"
              class="secondary"
              onclick={() => (amount = preset)}
            >
              {money(preset, currency, 1)}
            </button>{/each}
        </div>
        {#if manualQuote}<p>
            Credits added {money(manualQuote.credit)} · Processing {money(
              manualQuote.payment,
            )}{#if manualQuote.forex}
              · Currency conversion {money(manualQuote.forex)}{/if}
          </p>{/if}
        <label class="settings-check">
          <input type="checkbox" name="save_for_auto_topup" />Save a payment method for
          auto-top-up
        </label>
        <button
          class="primary"
          disabled={status.busy || !billing.enabled || !manualQuote}
        >
          Continue to Stripe Checkout
        </button>
      </form>
    </section>
    <section class="settings-preference-card">
      <h2>Auto-top-up</h2>
      <p>
        {billing.auto_topup.enabled ? 'Enabled' : 'Disabled'} · {billing.auto_topup
          .payment_method_configured
          ? 'Payment method saved'
          : 'Save a payment method during a top-up.'}
      </p>
      {#if billing.auto_topup.paused_reason}<p>
          {pauses[billing.auto_topup.paused_reason] ||
            'Paused. Review your settings before enabling again.'}
        </p>{/if}
      {#key billing.auto_topup}
        <form onsubmit={autoTopup}>
          <label class="settings-check">
            <input
              type="checkbox"
              name="enabled"
              checked={billing.auto_topup.enabled}
            />Enable auto-top-up
          </label>
          <label>
            Top-up amount (EUR)<input
              type="number"
              step="0.01"
              min="0"
              name="amount"
              bind:value={autoAmount}
              required
            />
          </label>
          {#if autoQuote}<p>Credits added after fees {money(autoQuote.credit)}.</p>{/if}
          <label>
            Top up below (EUR)<input
              type="number"
              step="0.01"
              min="0"
              name="threshold"
              value={billing.auto_topup.threshold_minor / 100}
              required
            />
          </label>
          <label>
            Monthly limit (EUR)<input
              type="number"
              step="0.01"
              min="0"
              name="monthly_cap"
              value={billing.auto_topup.monthly_cap_minor / 100}
              required
            />
          </label>
          <label>
            Minimum hours between top-ups<input
              type="number"
              min="0"
              name="cooldown_hours"
              value={billing.auto_topup.cooldown_seconds / 3600}
              required
            />
          </label>
          <label class="settings-check">
            <input type="checkbox" name="consent" />I agree to automatic EUR charges under
            these limits
          </label>
          <button class="primary" disabled={status.busy}>Save auto-top-up</button>
        </form>
      {/key}
    </section>
    <section class="settings-preference-card">
      <h2>Top-up history</h2>
      <div class="ai-table-scroll">
        <table>
          <thead>
            <tr><th>Time</th><th>Payment</th><th>Credits</th><th>Status</th></tr>
          </thead><tbody>
            {#each billing.purchases as item (item.id)}<tr>
                <td>{dateTime(item.created_at)}</td><td>
                  {money(item.amount_minor, item.currency, 100)}
                </td><td>{money(item.credit_micro)}</td><td>{item.status}</td>
              </tr>{:else}<tr><td colspan="4">No top-ups yet.</td></tr>{/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
  <button
    class="secondary"
    type="button"
    disabled={status.busy}
    onclick={() => {
      checks = 0;
      run(load);
    }}
  >
    Refresh billing
  </button>
  <nav class="ai-related-links" aria-label="Related settings">
    <a href="/settings/ai/usage">AI usage →</a><a href="/settings/ai">AI settings →</a>
  </nav>
</section>
