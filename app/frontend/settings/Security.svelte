<script>
  import EmptyState from '../EmptyState.svelte';
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Dialog from '../Dialog.svelte';
  import Feedback from './Feedback.svelte';
  import { settingsAction, values } from './actions.svelte.js';
  import { passkey } from '../../assets/passkeys.js';
  import { reauthenticate } from '../../assets/reauth.js';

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

  async function authorized(path, body, method = 'POST') {
    try {
      return await api(path, method, body);
    } catch (error) {
      if (error.code !== 'reauthentication_required' || !(await reauthenticate()))
        throw error;
      return api(path, method, body);
    }
  }
  function action(path, body, message) {
    run(async () => {
      const result = await authorized(base + path, body);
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
      const challenge = await authorized(base + '/passkeys/start', input);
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
      policy = await authorized('/admin/auth-policy', $state.snapshot(policy), 'PUT');
    }, 'Authentication settings saved.');
  }
  function downloadCodes() {
    const url = URL.createObjectURL(
      new Blob([codes.join('\n') + '\n'], { type: 'text/plain' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'todoer-recovery-codes.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

{#if available === false}
  <p>Account security is available on the real authentication instance.</p>
{:else if security}
  <section class="security-card">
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
      <form onsubmit={password}>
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
        <div class="confirmation-actions">
          <button
            type="button"
            onclick={() => {
              passwordDialog = false;
            }}
          >
            Cancel
          </button><button class="primary" disabled={status.busy || signedOut}>
            Save password
          </button>
        </div>
      </form>
    </Dialog>{/if}
  <section class="security-card" id="totp">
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
        onclick={() => {
          if (confirm('Disable your authenticator app? You will need to sign in again.'))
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
            setup = await authorized(base + '/totp/start', {});
          })}
      >
        Set up authenticator
      </button>
    {/if}
  </section>
  <section class="security-card" id="passkeys">
    <h2>Passkeys</h2>
    <ul>
      {#each security.passkeys as key (key.id)}
        <li>
          {key.label}
          <button
            type="button"
            class="secondary"
            disabled={status.busy || signedOut}
            onclick={() => {
              if (confirm('Remove this passkey?'))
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
  <section class="security-card">
    <h2>Recovery codes</h2>
    <p>{security.recovery_codes_remaining} codes remaining.</p>
    <button
      type="button"
      class="secondary"
      disabled={status.busy || signedOut}
      onclick={() => {
        if (confirm('Generate new recovery codes? Existing codes will stop working.'))
          action('/recovery-codes', {});
      }}
    >
      Generate recovery codes
    </button>
    {#if codes.length}
      <p>Save these one-time codes somewhere safe.</p>
      <pre>{codes.join('\n')}</pre>
      <button type="button" class="secondary" onclick={downloadCodes}>
        Download recovery codes
      </button>
      {#if signedOut}<a href="/signin?next=%2Fsettings%2Fsecurity">Sign in again</a>{/if}
    {/if}
  </section>
  {#if policy}
    <section class="security-card">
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
<Feedback {status} />
{#if status.error && !security}<button onclick={load}>Retry loading</button>{/if}
