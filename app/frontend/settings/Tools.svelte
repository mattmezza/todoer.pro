<script>
  import { confirmAction } from '../confirmation.svelte.js';
  import EmptyState from '../EmptyState.svelte';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime, values } from './actions.svelte.js';

  const { status, run } = settingsAction();
  let available = $state();
  let rows = $state([]);
  let allLists = $state(false);
  let selected = $state([]);
  let permissions = $state(['read']);
  let never = $state(false);
  let grant = $state();

  const title = (id) =>
    appState.session?.lists.find((list) => list.id === id)?.title || id;
  const spaceTitle = (id) =>
    appState.session?.spaces.find((space) => space.id === id)?.title || id;

  function load() {
    run(async () => {
      available = (await api('/account/settings')).credential_management;
      if (available) rows = await api('/credentials');
    });
  }
  onMount(load);
  function create(event) {
    event.preventDefault();
    const data = values(event.currentTarget);
    run(async () => {
      grant = await api('/credentials', 'POST', {
        audience: data.audience,
        permissions: [...permissions],
        list_ids: allLists ? [] : [...selected],
        all_lists: allLists,
        ttl_secs: never ? 0 : Number(data.ttl_days) * 86400,
      });
      rows = await api('/credentials');
    }, 'Credential created.');
  }
  async function revoke(id) {
    if (await confirmAction('Revoke access for this credential?'))
      run(async () => {
        await api('/credentials/' + encodeURIComponent(id) + '/revoke', 'POST', {});
        rows = await api('/credentials');
      }, 'Credential revoked.');
  }
</script>

<section class="settings-preference-card">
  <h2>Connect a tool</h2>
  <p class="muted">Give an AI agent or script access to the lists you choose.</p>
  {#if available === false}<p>
      Credential management is unavailable on this installation.
    </p>
  {:else if available}
    {#if grant}
      <section aria-label="New credential">
        <h3>Copy your credential now</h3>
        <p>Store this credential securely. This is its only display.</p>
        <label>Credential<textarea readonly value={grant.token}></textarea></label>
        <button
          type="button"
          class="secondary"
          onclick={() =>
            run(() => navigator.clipboard.writeText(grant.token), 'Credential copied.')}
        >
          Copy credential
        </button>
        <button type="button" onclick={() => (grant = undefined)}>Done</button>
      </section>
    {:else}
      <details class="credential-create">
        <summary>Create a credential…</summary>
        <form onsubmit={create}>
          <label>
            Connection type<select name="audience">
              <option value="mcp">AI agent (MCP)</option><option value="rest">
                Script (REST API)
              </option>
            </select>
          </label>
          <fieldset>
            <legend>Permissions</legend>
            {#each [['read', 'Read'], ['write', 'Write (includes read)'], ['admin', 'Admin (requires ownership)']] as [id, label] (id)}
              <label class="settings-check">
                <input type="checkbox" value={id} bind:group={permissions} />{label}
              </label>
            {/each}
          </fieldset>
          <fieldset>
            <legend>List access</legend>
            <label class="settings-check">
              <input type="checkbox" bind:checked={allLists} />All current and future
              accessible lists
            </label>
            {#if !allLists}<div>
                {#each appState.session?.lists || [] as list (list.id)}
                  <label class="settings-check">
                    <input
                      type="checkbox"
                      value={list.id}
                      bind:group={selected}
                    />{list.title}
                  </label>
                {/each}
              </div>{/if}
          </fieldset>
          <label>
            Expires after (days)<input
              name="ttl_days"
              type="number"
              min="1"
              max="90"
              value="30"
              disabled={never}
              required
            />
          </label>
          <label class="settings-check">
            <input type="checkbox" bind:checked={never} />Never expires (until revoked)
          </label>
          <button
            class="primary"
            disabled={status.busy ||
              !permissions.length ||
              (!allLists && !selected.length)}
          >
            Create credential
          </button>
        </form>
      </details>
    {/if}
    <details class="credential-history">
      <summary>Manage connected tools</summary>
      <ul>
        {#each rows as row (row.id)}
          <li>
            <code>{row.id}</code>
            <p>{row.audience} · {row.permissions.join(', ')}</p>
            <p>
              {[
                ...(row.workspace_ids || []).map(spaceTitle),
                ...(row.list_ids || []).map(title),
              ].join(', ') || 'All current and future accessible lists'} · {row.expires_at
                ? 'Expires ' + dateTime(row.expires_at)
                : 'Never expires'}
            </p>
            {#if row.revoked}<span>Revoked</span>{:else}<button
                class="secondary"
                disabled={status.busy}
                onclick={() => revoke(row.id)}
              >
                Revoke access
              </button>{/if}
          </li>
        {:else}<li>
            <EmptyState inline icon="link" title="No connected tools yet." />
          </li>{/each}
      </ul>
    </details>
  {/if}
</section>
<Feedback {status} />
{#if status.error && available === undefined}<button onclick={load}>
    Retry loading
  </button>{/if}
