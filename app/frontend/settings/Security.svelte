<script>
  import FormActions from '../FormActions.svelte';
  import { confirmAction } from '../confirmation.svelte.js';
  import EmptyState from '../EmptyState.svelte';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Dialog from '../Dialog.svelte';
  import Feedback from './Feedback.svelte';
  import { settingsAction, values } from './actions.svelte.js';
  import { passkey } from '../../assets/passkeys.js';

  const { status, run } = settingsAction();
  const base = '/account';
  let available = $state();
  let security = $state();
  let policy = $state();
  let setup = $state();
  let codes = $state([]);
  let signedOut = $state(false);
  let passwordDialog = $state(false);

  function load() {
    run(async () => {
      available = (await api('/account/settings')).account_security;
      if (available) {
        security = await api(base + '/security');
        if (appState.session?.is_platform_admin) policy = await api('/admin/auth-policy');
      }
    });
  }
  onMount(load);

  function action(path, body, message) {
    run(async () => {
      const result = await api(base + path, 'POST', body);
      if (path === '/password') passwordDialog = false;
      if (result.redirect) location.assign(result.redirect);
      else {
        if (result.recovery_codes) codes = result.recovery_codes;
        signedOut = !!result.reauthenticate;
        if (!signedOut) security = await api(base + '/security');
      }
    }, message);
  }
  function password(event) {
    event.preventDefault();
    const input = values(event.currentTarget);
    if (input.password !== input.password_confirmation) {
      status.error = 'New passwords do not match.';
      return;
    }
    action('/password', input);
  }
  function addKey(event) {
    event.preventDefault();
    const input = values(event.currentTarget);
    run(async () => {
      const challenge = await api(base + '/passkeys/start', 'POST', input);
      const credential = await passkey(challenge.options, true);
      const result = await api(base + '/passkeys/finish', 'POST', {
        challenge_id: challenge.challenge_id,
        credential,
      });
      codes = result.recovery_codes || [];
      signedOut = !!result.reauthenticate;
      if (!signedOut) security = await api(base + '/security');
    }, 'Passkey added.');
  }
  function finishTotp(event) {
    event.preventDefault();
    const { code } = values(event.currentTarget);
    const { setup_id } = setup;
    setup = undefined;
    action('/totp/finish', { setup_id, code });
  }
  function savePolicy(event) {
    event.preventDefault();
    run(async () => {
      policy = await api('/admin/auth-policy', 'PUT', $state.snapshot(policy));
    }, 'Authentication settings saved.');
  }
  let codesUrl = $state();
  $effect(() => {
    if (!codes.length) return;
    const url = URL.createObjectURL(
      new Blob([codes.join('\n') + '\n'], { type: 'text/plain' }),
    );
    codesUrl = url;
    return () => URL.revokeObjectURL(url);
  });
</script>

{#if available === false}
  <section class="settings-preference-card">
    <EmptyState
      icon="shield"
      title="Account security unavailable"
      description="Account security is available on the real authentication instance."
    />
  </section>
{:else if security}
  <section class="settings-preference-card security-card">
    <h2>{security.email}</h2>
    <p>
      {security.has_password ? 'Password set' : 'No password set'} · {security.totp_enabled
        ? 'Two-factor authentication enabled'
        : 'Two-factor authentication off'}
    </p>
    <button
      type="button"
      class="secondary"
      disabled={status.busy || signedOut}
      onclick={() => (passwordDialog = true)}
    >
      {security.has_password ? 'Change password' : 'Set password'}
    </button>
  </section>
  {#if passwordDialog}
    <Dialog
      title={security.has_password ? 'Change password' : 'Set password'}
      onclose={() => (passwordDialog = false)}
    >
      <form class="entry-form" onsubmit={password}>
        {#if security.has_password}<label>
            Current password<input
              type="password"
              name="current_password"
              autocomplete="current-password"
              required
            />
          </label>{/if}
        <label>
          New password<input
            type="password"
            name="password"
            autocomplete="new-password"
            minlength="12"
            maxlength="256"
            required
          />
        </label>
        <label>
          Confirm new password<input
            type="password"
            name="password_confirmation"
            autocomplete="new-password"
            minlength="12"
            maxlength="256"
            required
          />
        </label>
        <Feedback {status} />
        <FormActions
          oncancel={() => (passwordDialog = false)}
          submitLabel="Save password"
          busy={status.busy}
          disabled={signedOut}
        />
      </form>
    </Dialog>{/if}
  <section class="settings-preference-card security-card" id="totp">
    <h2>Authenticator app</h2>
    {#if setup}
      <form onsubmit={finishTotp}>
        <img
          width="180"
          height="180"
          src={'data:image/png;base64,' + setup.qr}
          alt="Scan this QR code with your authenticator"
        />
        <p>Manual setup key <code>{setup.secret}</code></p>
        <label>
          Verification code<input
            name="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            required
          />
        </label>
        <button type="submit" class="primary" disabled={status.busy}>
          Enable two-factor authentication
        </button>
      </form>
    {:else if security.totp_enabled}
      <button
        type="button"
        class="secondary"
        disabled={status.busy || signedOut}
        onclick={async () => {
          if (
            await confirmAction(
              'Disable your authenticator app? You will need to sign in again.',
            )
          )
            action('/totp/disable', {});
        }}
      >
        Disable authenticator
      </button>
    {:else}
      <button
        type="button"
        class="secondary"
        disabled={status.busy || signedOut}
        onclick={() =>
          run(async () => {
            setup = await api(base + '/totp/start', 'POST', {});
          })}
      >
        Set up authenticator
      </button>
    {/if}
  </section>
  <section class="settings-preference-card security-card" id="passkeys">
    <h2>Passkeys</h2>
    <ul>
      {#each security.passkeys as key (key.id)}
        <li>
          {key.label}
          <button
            type="button"
            class="secondary"
            disabled={status.busy || signedOut}
            onclick={async () => {
              if (await confirmAction('Remove this passkey?'))
                action('/passkeys/remove', { id: key.id }, 'Passkey removed.');
            }}
          >
            Remove
          </button>
        </li>
      {:else}<li><EmptyState inline icon="shield" title="No passkeys yet." /></li>{/each}
    </ul>
    <form onsubmit={addKey}>
      <label>
        Passkey name<input name="label" maxlength="100" placeholder="This device" />
      </label><button type="submit" class="primary" disabled={status.busy || signedOut}>
        Add passkey
      </button>
    </form>
  </section>
  <section class="settings-preference-card security-card">
    <h2>Recovery codes</h2>
    <p>{security.recovery_codes_remaining} codes remaining.</p>
    <button
      type="button"
      class="secondary"
      disabled={status.busy || signedOut}
      onclick={async () => {
        if (
          await confirmAction(
            'Generate new recovery codes? Existing codes will stop working.',
          )
        )
          action('/recovery-codes', {});
      }}
    >
      Generate recovery codes
    </button>
    {#if codes.length}
      <p>Save these one-time codes somewhere safe.</p>
      <pre>{codes.join('\n')}</pre>
      <a class="secondary" href={codesUrl} download="todoer-recovery-codes.txt">
        Download recovery codes
      </a>
      {#if signedOut}<a href="/signin?next=%2Fsettings%2Fsecurity">Sign in again</a>{/if}
    {/if}
  </section>
  {#if policy}
    <section class="settings-preference-card security-card">
      <h2>Authentication policy</h2>
      <form onsubmit={savePolicy}>
        <label class="settings-check">
          <input type="checkbox" bind:checked={policy.google_enabled} /> Allow sign-in with
          Google
        </label>
        <label class="settings-check">
          <input type="checkbox" bind:checked={policy.signup_enabled} /> Allow new registrations
        </label>
        <button type="submit" class="primary" disabled={status.busy || signedOut}>
          Save authentication policy
        </button>
      </form>
    </section>
  {/if}
{/if}
{#if !passwordDialog}<Feedback {status} />{/if}
{#if status.error && !security}<button onclick={load}>Retry loading</button>{/if}
