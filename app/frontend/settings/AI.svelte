<script>
  import { confirmAction } from '../confirmation.svelte.js';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { navigate, appState } from '../state.svelte.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime } from './actions.svelte.js';

  let { screen } = $props();
  const setup = $derived(screen === 'setup');
  const guided = $derived(setup && appState.url.searchParams.get('enable') === '1');
  const { status, run } = settingsAction();
  const base = '/api/account/ai';
  let policy = $state();
  let models = $state([]);
  let notices = $state([]);
  let credits = $state();
  let capture = $state();
  let funding = $state('');
  let modelId = $state('');
  let enabled = $state(false);
  let apiKey = $state('');
  const model = $derived(models.find((item) => item.id === modelId && item.enabled));
  const creditReady = $derived((credits?.wallet?.available_micro || 0) > 0);
  const fundingReady = $derived(
    funding === 'credits'
      ? policy?.managed_ai_allowed && !policy.billing_blocked
      : funding === 'byok' && policy?.byok_allowed && policy.key_status === 'valid',
  );
  const ready = $derived(
    !!model && fundingReady && (funding !== 'credits' || creditReady),
  );
  const unread = $derived(notices.some((notice) => notice.unread));
  const eur = (micro) => '€' + (micro / 1e6).toFixed(4);

  async function loadPolicy(preserve = false) {
    const [next, catalog, news] = await Promise.all([
      api(base + '/settings'),
      api(base + '/models'),
      setup ? api(base + '/notices') : { notices: [] },
    ]);
    policy = next;
    models = catalog.models;
    notices = news.notices;
    if (!preserve) {
      funding = next.funding === 'none' ? '' : next.funding;
      modelId = next.model_id || '';
      enabled = next.user_ai_enabled;
    }
    if (setup || next.funding === 'credits') {
      credits = await api('/api/account/billing').catch(() => undefined);
    }
  }
  function load() {
    run(async () => {
      await Promise.all([
        loadPolicy(),
        !setup &&
          api('/capture/preferences').then((value) => {
            capture = value;
          }),
      ]);
    });
  }
  onMount(load);

  function savePolicy(event) {
    event.preventDefault();
    if (!setup && enabled && !ready) {
      navigate('/settings/ai/setup?enable=1');
      return;
    }
    run(
      async () => {
        policy = await api(base + '/settings', 'PUT', {
          funding: funding || 'none',
          model_id: modelId || null,
          revision: policy.revision,
          user_ai_enabled: setup ? guided || policy.user_ai_enabled : enabled,
        });
        await loadPolicy();
        if (guided) await navigate('/settings/ai/setup');
      },
      guided ? 'AI enabled.' : 'AI preferences saved.',
    );
  }
  function saveKey(event) {
    event.preventDefault();
    const key = apiKey;
    apiKey = '';
    run(async () => {
      await api(base + '/key', 'PUT', {
        key,
        model_id: modelId,
        revision: policy.revision,
      });
      await loadPolicy();
    }, 'OpenRouter key connected.');
  }
</script>

{#if capture}
  <form
    class="ai-preferences"
    onsubmit={(event) => {
      event.preventDefault();
      run(async () => {
        capture = await api('/capture/preferences', 'PUT', $state.snapshot(capture));
      }, 'Capture preferences saved.');
    }}
  >
    <section class="settings-preference-card">
      <h2>Task capture</h2>
      <label class="settings-check">
        <input
          type="checkbox"
          name="smart_enabled"
          bind:checked={capture.smart_enabled}
        /><span>
          Recognize shortcuts<small>Pick lists, tags, and priorities as you type.</small>
        </span>
      </label>
      {#if capture.smart_enabled}<div class="settings-dependent">
          <label class="settings-check">
            <input
              type="checkbox"
              name="date_enabled"
              bind:checked={capture.date_enabled}
            /><span>
              Recognize date phrases<small>
                Turn phrases like “tomorrow” into dates.
              </small>
            </span>
          </label>
        </div>{/if}
      <label class="settings-check">
        <input
          type="checkbox"
          name="repeat_capture"
          bind:checked={capture.repeat_capture}
        />Keep quick capture open after saving
      </label>
    </section>
    <section class="settings-preference-card">
      <h2>AI guidance</h2>
      <details open={!!capture.ai_instructions}>
        <summary>Personal instructions <span class="muted">· optional</span></summary>
        <label>
          Instructions<textarea
            name="ai_instructions"
            bind:value={capture.ai_instructions}
            maxlength="1000"
            rows="4"
            placeholder="For example: keep tasks short and actionable."></textarea>
        </label>
        <p class="muted">
          Used only when you request AI assistance. Avoid sensitive details.
        </p>
      </details>
    </section>
    <div><button class="primary" disabled={status.busy}>Save preferences</button></div>
  </form>
{/if}
<div class="ai-billing-panel">
  <Feedback {status} />
  {#if policy && !setup}
    <section class="settings-preference-card">
      <h2>Built-in AI features</h2>
      <p>
        Get help breaking down tasks and organizing your work. Your connected agents work
        independently of built-in AI.
      </p>
      {#if policy.user_ai_enabled || ready}
        <form onsubmit={savePolicy}>
          <label class="settings-check">
            <input type="checkbox" name="user_ai_enabled" bind:checked={enabled} /><span>
              Allow built-in AI<small>
                Switch off to stop new AI requests. Requests already sent may finish.
              </small>
            </span>
          </label>
          <button class="primary" disabled={status.busy}>Save AI preferences</button>
        </form>
      {:else}
        <p>
          {models.some((item) => item.enabled)
            ? 'Choose your model and payment source.'
            : 'Built-in AI is waiting for a supported model.'}
        </p>
        <a class="primary" href="/settings/ai/setup?enable=1">Set up and enable AI</a>
      {/if}
    </section>
  {:else if policy}
    <section class="settings-preference-card">
      <h2>{guided ? 'Set up and enable AI' : 'Choose model and funding'}</h2>
      <form id="ai-setup-policy" onsubmit={savePolicy}>
        <fieldset class="ai-funding-fieldset">
          <legend>Choose how to pay</legend>
          <div class="ai-funding-options">
            <label class="settings-check ai-funding-option">
              <input
                type="radio"
                name="funding"
                value="credits"
                bind:group={funding}
                required
              /><span>
                <strong>Todoer credits</strong><small>
                  Administrator approval required.
                </small>
              </span>
            </label>
            <label class="settings-check ai-funding-option">
              <input
                type="radio"
                name="funding"
                value="byok"
                bind:group={funding}
                disabled={!policy.byok_allowed}
                required
              /><span>
                <strong>My OpenRouter key</strong><small>
                  OpenRouter bills your account directly.
                </small>
              </span>
            </label>
          </div>
        </fieldset>
        <label>
          Choose a model<select name="model_id" bind:value={modelId} required>
            <option value="">
              Choose a model
            </option>{#each models.filter((item) => item.enabled) as item (item.id)}<option
                value={item.id}
              >
                {item.name || item.id}
              </option>{/each}
          </select>
        </label>
        {#if model}<p>
            {funding === 'byok'
              ? 'Your OpenRouter account pays the provider’s applicable rates.'
              : 'Credit rates per million tokens: input ' +
                eur(model.input_micro_per_million) +
                ', output ' +
                eur(model.output_micro_per_million) +
                '.'}
          </p>{/if}
        {#if !models.some((item) => item.enabled)}<p>
            No supported models are available yet. Ask an administrator to enable one.
          </p>{/if}
      </form>
    </section>
    {#if funding === 'credits'}
      <section class="settings-preference-card">
        <h2>Get access to Todoer credits</h2>
        {#if policy.billing_blocked}<p>
            An administrator needs to review your billing account.
          </p>
        {:else if policy.managed_ai_allowed}<p>
            {creditReady ? 'Credits are available.' : 'Add credits before enabling AI.'}
          </p>
          <a href="/settings/billing">Buy or manage credits →</a>
        {:else if policy.access_request === 'pending'}<p>
            Your request is being reviewed.
          </p>
        {:else}<p>Request access before using Todoer credits.</p>
          <button
            class="secondary"
            type="button"
            disabled={status.busy}
            onclick={() =>
              run(async () => {
                await api(base + '/access-request', 'POST', {});
                await loadPolicy(true);
              }, 'Access request sent.')}
          >
            Request access
          </button>{/if}
      </section>
    {:else if funding === 'byok'}
      <section class="settings-preference-card">
        <h2>Connect your OpenRouter key</h2>
        <p>
          {policy.key_status === 'valid'
            ? 'Your OpenRouter key is connected.'
            : 'Choose a model and connect your OpenRouter key.'}
        </p>
        <form onsubmit={saveKey}>
          <label>
            OpenRouter API key<input
              type="password"
              autocomplete="new-password"
              maxlength="512"
              bind:value={apiKey}
              required
            />
          </label><button
            class="primary"
            disabled={status.busy || !model || !policy.byok_allowed}
          >
            Validate and save key
          </button>
        </form>
        {#if policy.key_configured}<button
            type="button"
            class="secondary"
            disabled={status.busy}
            onclick={async () => {
              if (await confirmAction('Remove your OpenRouter key?'))
                run(async () => {
                  await api(base + '/key', 'DELETE');
                  await loadPolicy();
                }, 'Key removed.');
            }}
          >
            Remove key
          </button>{/if}
      </section>
    {/if}
    <section class="settings-preference-card">
      <h2>Finish setup</h2>
      {#if guided && !policy.user_ai_enabled}<p>
          When you request AI help, selected task content and related context are sent to
          OpenRouter.
        </p>{/if}
      <button
        class="primary"
        type="submit"
        form="ai-setup-policy"
        disabled={status.busy || !model || !fundingReady || (guided && !ready)}
      >
        {guided && !policy.user_ai_enabled ? 'Enable AI' : 'Save AI setup'}
      </button>
    </section>
    {#if unread}<details class="settings-preference-card">
        <summary>Account AI updates</summary>
        <ul>
          {#each notices as notice (notice.id)}<li>
              {notice.kind.replaceAll('_', ' ')} · {notice.state} · {dateTime(
                notice.created_at,
              )}
            </li>{/each}
        </ul>
        <button
          class="secondary"
          type="button"
          disabled={status.busy}
          onclick={() =>
            run(async () => {
              await api(base + '/notices', 'POST', {
                through: Math.max(...notices.map((notice) => notice.id)),
              });
              await loadPolicy(true);
            }, 'Updates marked as read.')}
        >
          Mark updates read
        </button>
      </details>{/if}
  {/if}
  {#if status.error && !policy}<button onclick={load}>Retry loading</button>{/if}
  <nav class="ai-related-links" aria-label="AI settings">
    {#if setup}<a href="/settings/ai">AI preferences →</a>{:else}<a
        href="/settings/ai/setup"
      >
        AI setup →
      </a>{/if}
    <a href="/settings/ai/tools">Connect an agent →</a><a href="/settings/ai/usage">
      AI usage →
    </a><a href="/settings/billing">Billing →</a>
  </nav>
</div>
