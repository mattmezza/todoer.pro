<script>
  import { api } from '../api.js';
  import { appState, refresh, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import Icon from '../Icon.svelte';

  let { kind, item } = $props();
  const id = $props.id();
  let isSpace = $derived(kind === 'workspace');
  let target = $derived(encodeURIComponent(item.id));
  let endpoint = $derived((isSpace ? '/workspaces/' : '/lists/') + target);
  let grants = $state([]);
  let people = $state({});
  let publicAccess = $state(null);
  let error = $state('');
  let busy = $state(false);
  let query = $state('');
  let matches = $state([]);
  let selected = $state('');
  let role = $state('viewer');
  let acknowledge = $state(false);
  let restricted = $state(item.restricted ?? false);
  let accessAck = $state(false);

  $effect(() => {
    appState.revision;
    const base = endpoint;
    const workspace = isSpace;
    const controller = new AbortController();
    const get = (path) => api(path, 'GET', undefined, {}, controller.signal);
    const fail = (problem) => {
      if (!controller.signal.aborted) error = problem.message;
    };
    get(base + (workspace ? '/members' : '/sharing'))
      .then((value) => {
        if (!controller.signal.aborted) grants = workspace ? value : value.direct_grants;
      })
      .catch(fail);
    if (workspace) {
      get(base + '/people')
        .then((value) => {
          if (!controller.signal.aborted)
            people = Object.fromEntries(value.map((person) => [person.id, person]));
        })
        .catch(fail);
    }
    get('/public-access/' + (workspace ? 'space/' : 'list/') + target)
      .then((value) => {
        if (!controller.signal.aborted) publicAccess = value;
      })
      .catch(fail);
    return () => controller.abort();
  });

  $effect(() => {
    const text = query.trim();
    selected = '';
    matches = [];
    if (!isSpace || text.length < 2) return;
    const controller = new AbortController();
    const path = endpoint + '/people?q=' + encodeURIComponent(text);
    const debounce = setTimeout(() => {
      api(path, 'GET', undefined, {}, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) matches = value;
        })
        .catch((problem) => {
          if (!controller.signal.aborted) error = problem.message;
        });
    }, 200);
    return () => {
      clearTimeout(debounce);
      controller.abort();
    };
  });

  async function apply(path, input) {
    if (busy) return false;
    busy = true;
    error = '';
    try {
      await api(endpoint + path, 'POST', { ...input, revision: item.revision });
      refresh();
      toast('Access updated.');
      return true;
    } catch (problem) {
      error = problem.message;
      return false;
    } finally {
      busy = false;
    }
  }

  async function add(event) {
    event.preventDefault();
    if (!selected || !acknowledge) return;
    if (
      await apply(isSpace ? '/members' : '/grants', {
        user_id: selected,
        role,
        acknowledge_access_change: acknowledge,
      })
    ) {
      query = '';
      selected = '';
      acknowledge = false;
    }
  }

  async function changeRole(event, grant) {
    const control = event.currentTarget;
    const value = control.value;
    control.value = grant.role;
    if (
      !(await confirmAction('Change this member’s access to the space and its lists?', {
        title: 'Change member role?',
        acceptLabel: 'Save role',
      }))
    )
      return;
    await apply('/members', {
      user_id: grant.user_id,
      role: value,
      acknowledge_access_change: true,
    });
  }

  async function revoke(grant) {
    if (
      !(await confirmAction(
        isSpace ? 'Remove this member from the space?' : 'Remove this direct share?',
        { title: 'Remove access?', acceptLabel: 'Remove' },
      ))
    )
      return;
    await apply(isSpace ? '/members/revoke' : '/grants/revoke', {
      user_id: grant.user_id,
    });
  }

  async function changePublic() {
    if (!publicAccess || busy) return;
    const enabled = !publicAccess.enabled;
    if (
      enabled &&
      !(await confirmAction(
        'Anyone with the link can view this content. They will have read-only access.',
        { title: 'Enable public link?', acceptLabel: 'Enable' },
      ))
    )
      return;
    busy = true;
    error = '';
    try {
      publicAccess = await api(
        '/public-access/' + (isSpace ? 'space/' : 'list/') + target,
        'PUT',
        { enabled, revision: publicAccess.revision },
      );
      toast(enabled ? 'Public link enabled.' : 'Public link disabled.');
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }

  async function copyPublic() {
    try {
      await navigator.clipboard.writeText(
        new URL(
          '/public/' + (isSpace ? 'space/' : 'list/') + publicAccess.reference,
          location.origin,
        ).href,
      );
      toast('Public link copied.');
    } catch {
      error = 'Clipboard unavailable.';
    }
  }
</script>

<section
  class="workspace-section grid gap-3"
  class:space-settings-card={isSpace}
  class:space-permissions={isSpace}
  aria-labelledby={id}
>
  <header class="permissions-heading">
    <h2 {id}>{isSpace ? 'Members and access' : 'Sharing'}</h2>
    <a
      class={isSpace ? 'secondary' : 'nav-link min-h-11 justify-self-start'}
      href={'/invitations/new?' +
        new URLSearchParams({ target_kind: kind, target_id: item.reference })}
    >
      {#if isSpace}<Icon name="paper-plane" size={16} />{/if}
      Invite by email…
    </a>
  </header>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if publicAccess?.can_manage}
    <div class="permissions-public">
      {#if isSpace}
        <div class="permissions-public-copy">
          <span class="permissions-mark"><Icon name="link" size={17} /></span>
          <div>
            <h3>Public access</h3>
            <p>
              {publicAccess.enabled
                ? 'Anyone with the link can view this space.'
                : 'The public link is off.'}
            </p>
          </div>
        </div>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class={isSpace ? 'secondary' : 'nav-link min-h-11'}
          disabled={busy}
          onclick={changePublic}
        >
          {publicAccess.enabled ? 'Disable public link' : 'Enable public link'}
        </button>
        {#if publicAccess.effective}<button
            type="button"
            class={isSpace ? 'secondary' : 'nav-link min-h-11'}
            onclick={copyPublic}
          >
            Copy public link
          </button>{/if}
        {#if publicAccess.inherited}<span class="muted">
            Public access also applies through the space.
          </span>{/if}
      </div>
    </div>
  {/if}
  {#if !isSpace}
    <form
      class="entry-form grid gap-2"
      onsubmit={(event) => {
        event.preventDefault();
        apply('/access', { restricted, acknowledge_access_change: accessAck });
      }}
    >
      <label for={id + '-visibility'}>List visibility</label>
      <select id={id + '-visibility'} bind:value={restricted} disabled={busy}>
        <option value={false}>Inherited from space</option>
        <option value={true}>Space owners and direct shares</option>
      </select>
      {#if item.restricted && !restricted}
        <label class="flex min-h-11 items-center gap-2">
          <input type="checkbox" bind:checked={accessAck} required /> I approve sharing this
          list and its tasks with additional space members.
        </label>
      {/if}
      <button
        class="primary justify-self-start"
        disabled={busy || restricted === item.restricted}
      >
        Save visibility
      </button>
    </form>
    <h3>Direct shares</h3>
  {/if}
  <div class="workspace-rows member-rows">
    {#each grants as grant (grant.user_id)}
      {@const person = people[grant.user_id]}
      <article class="member-row">
        <div class="member-identity">
          {#if isSpace}<span class="permissions-mark" aria-hidden="true">
              {(person?.name || grant.user_id).charAt(0).toUpperCase()}
            </span>{/if}
          <div>
            <strong class="break-anywhere">
              {person?.name || grant.user_id}
            </strong>{#if person?.email}<small>{person.email}</small>{/if}
          </div>
        </div>
        {#if isSpace}
          <select
            aria-label={'Role for ' + (person?.name || grant.user_id)}
            value={grant.role}
            disabled={busy}
            onchange={(event) => changeRole(event, grant)}
          >
            <option value="viewer">Viewer</option><option value="editor">
              Editor
            </option><option value="owner">Owner</option>
          </select>
        {:else}<span>{grant.role}</span>{/if}
        <button
          type="button"
          class="nav-link min-h-11"
          aria-label={'Remove ' + (person?.name || grant.user_id)}
          disabled={busy}
          onclick={() => revoke(grant)}
        >
          Remove
        </button>
      </article>
    {:else}
      {#if !isSpace}<p class="muted">No direct shares.</p>{/if}
    {/each}
  </div>
  <form class="entry-form grid gap-2 permissions-add" onsubmit={add}>
    {#if isSpace}<h3>Add a member</h3>{/if}
    <div class="field">
      {#if isSpace}
        <label for={id + '-person'}>Find an existing account</label>
        <input
          id={id + '-person'}
          type="search"
          bind:value={query}
          placeholder="Name or email"
          autocomplete="off"
          disabled={busy}
        />
        {#if matches.length}
          <fieldset class="grid gap-1">
            <legend>Choose an account</legend>
            {#each matches as match (match.id)}
              <label class="flex min-h-11 items-center gap-2">
                <input type="radio" bind:group={selected} value={match.id} />
                {match.name}
                {match.email}
              </label>
            {/each}
          </fieldset>
        {/if}
      {:else}
        <label for={id + '-person'}>Existing user ID</label>
        <input
          id={id + '-person'}
          bind:value={selected}
          autocomplete="off"
          required
          disabled={busy}
        />
      {/if}
    </div>
    <div class="field">
      <label for={id + '-role'}>{isSpace ? 'Member role' : 'List role'}</label>
      <select id={id + '-role'} bind:value={role} disabled={busy}>
        <option value="viewer">Viewer</option><option value="editor">
          Editor
        </option>{#if isSpace}<option value="owner">Owner</option>{/if}
      </select>
    </div>
    <label class="permissions-ack flex min-h-11 items-center gap-2">
      <input type="checkbox" bind:checked={acknowledge} required /> I approve granting the selected
      account access.
    </label>
    <button
      class="primary justify-self-start"
      disabled={!selected || !acknowledge || busy}
    >
      {isSpace ? 'Add member' : 'Save direct share'}
    </button>
  </form>
</section>
