<script>
  import EmptyState from '../EmptyState.svelte';
  import { api } from '../api.js';
  import { appState, toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';

  let kind = $derived(appState.url.searchParams.get('target_kind') || '');
  let reference = $derived(appState.url.searchParams.get('target_id') || '');
  let id = $derived(
    (kind === 'workspace' ? appState.session.spaces : appState.session.lists).find(
      (item) => item.reference === reference,
    )?.id || reference,
  );
  let endpoint = $derived(
    '/invitations?' + new URLSearchParams({ target_kind: kind, target_id: id }),
  );
  let invitations = $state(null);
  let error = $state('');
  let email = $state('');
  let role = $state('viewer');
  let approve = $state(false);
  let link = $state('');
  let busy = $state(false);
  let key = '';

  $effect(() => {
    const controller = new AbortController();
    invitations = null;
    link = '';
    api(endpoint, 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) invitations = value;
      })
      .catch((problem) => {
        if (!controller.signal.aborted) error = problem.message;
      });
    return () => controller.abort();
  });

  async function create(event) {
    event.preventDefault();
    if (busy || !approve) return;
    busy = true;
    error = '';
    try {
      key ||= crypto.randomUUID();
      const result = await api(
        '/invitations',
        'POST',
        {
          target_kind: kind,
          target_id: id,
          email,
          role,
          acknowledge_access_change: approve,
        },
        { 'Idempotency-Key': key },
      );
      link = result.link;
      invitations = [
        result.invitation,
        ...invitations.filter((item) => item.id !== result.invitation.id),
      ];
      key = '';
      approve = false;
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }

  async function revoke(item) {
    if (
      busy ||
      !(await confirmAction(
        'The recipient will no longer be able to accept this invitation.',
        { title: 'Revoke invitation?', acceptLabel: 'Revoke' },
      ))
    )
      return;
    busy = true;
    error = '';
    try {
      await api('/invitations/' + item.id + '/revoke', 'POST');
      invitations = invitations.map((invite) =>
        invite.id === item.id ? { ...invite, revoked: true } : invite,
      );
      link = '';
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast('Invitation link copied.');
    } catch {
      error = 'Select the link to copy it.';
    }
  }
</script>

<div class="breadcrumbs">
  <a
    href={kind === 'workspace'
      ? '/workspaces/' + encodeURIComponent(reference) + '/settings'
      : '/lists/' + encodeURIComponent(reference) + '/sharing'}
  >
    Sharing
  </a>
</div>
<h1>Invite someone</h1>
{#if error}<p role="alert">{error}</p>{/if}
{#if invitations}
  <p>The recipient must sign in to Google with the email address you enter.</p>
  <form class="entry-form grid gap-3" onsubmit={create}>
    <label for="invited-email">Google account email</label>
    <input
      id="invited-email"
      type="email"
      bind:value={email}
      oninput={() => {
        key = '';
      }}
      required
      disabled={busy}
    />
    <label for="invited-role">Access</label>
    <select
      id="invited-role"
      bind:value={role}
      onchange={() => {
        key = '';
      }}
      disabled={busy}
    >
      <option value="viewer">Viewer</option><option value="editor">Editor</option>
    </select>
    <label class="flex min-h-11 items-center gap-2">
      <input type="checkbox" bind:checked={approve} required /> I approve granting this access.
    </label>
    <button class="primary justify-self-start" disabled={busy || !approve}>
      Create invitation
    </button>
    {#if link}
      <label for="invitation-link">Invitation link</label>
      <input id="invitation-link" value={link} readonly />
      <button type="button" class="nav-link min-h-11 justify-self-start" onclick={copy}>
        Copy invitation link
      </button>
    {/if}
  </form>
  <section class="workspace-section">
    <h2>Invitations</h2>
    <ul>
      {#each invitations as invitation (invitation.id)}
        {@const status = invitation.claimed_by
          ? 'Accepted'
          : invitation.revoked
            ? 'Revoked'
            : invitation.expires_at <= Date.now() / 1000
              ? 'Expired'
              : 'Pending'}
        <li class="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-2">
          <span class="break-all">{invitation.email}</span><span>
            {invitation.role} · {status}
          </span>
          {#if status === 'Pending'}<button
              type="button"
              class="nav-link min-h-11"
              disabled={busy}
              onclick={() => revoke(invitation)}
            >
              Revoke
            </button>{/if}
        </li>
      {:else}<li><EmptyState inline icon="inbox" title="No invitations." /></li>{/each}
    </ul>
  </section>
{/if}
