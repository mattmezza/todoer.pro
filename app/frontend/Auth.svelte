<script>
  import { request } from '../assets/request.js';
  import { passkey } from '../assets/passkeys.js';
  import Icon from './Icon.svelte';

  let { mode, next, google, signup } = $props();
  let busy = $state(false),
    message = $state(''),
    failure = $state(false),
    expired = $state(false),
    confirmed = $state(false),
    email = $state(''),
    emailField = $state();
  let token = '';
  if (['verify', 'reset'].includes(mode)) {
    token = new URLSearchParams(location.hash.slice(1)).get('token') || '';
    if (token) history.replaceState(null, '', location.pathname + location.search);
  }
  const labels = {
    login: 'Sign in',
    register: 'Create account',
    mfa: 'Verify and sign in',
    forgot: 'Send reset link',
    reset: 'Save new password',
    verify: 'Verify email & create account',
  };
  async function post(url, data) {
    const response = await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok)
      throw Object.assign(
        Error(result.error?.message || 'Could not complete this request.'),
        { code: result.error?.code },
      );
    return result;
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    message = '';
    failure = expired = false;
    try {
      await action();
    } catch (error) {
      failure = true;
      expired = error.code === 'mfa_expired';
      message =
        error.name === 'NotAllowedError'
          ? 'Passkey request cancelled or unavailable. Try another sign-in method.'
          : error.message;
    } finally {
      busy = false;
    }
  }
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = { ...Object.fromEntries(new FormData(form)), next };
    run(async () => {
      if (mode === 'verify' || mode === 'reset') {
        if (!token)
          throw Error('Open the complete link from your email. It may have expired.');
        data.token = token;
      }
      const result = await post('/auth/local/' + mode, data);
      if (result.mfa)
        return location.assign('/signin?step=mfa&next=' + encodeURIComponent(next));
      if (result.redirect) return location.assign(result.redirect);
      message = result.message || '';
      if (mode === 'register') {
        confirmed = true;
        message ||= 'Check your inbox for your verification link.';
      }
      if (mode === 'forgot') email = '';
    });
  }
  function useKey() {
    run(async () => {
      const start = await post('/auth/passkey/start', {
        email,
        next,
        ...(mode === 'reset' ? { reset_token: token } : {}),
      });
      const credential = await passkey(start.options);
      const result = await post('/auth/passkey/finish', {
        challenge_id: start.challenge_id,
        credential,
      });
      if (result.redirect) location.assign(result.redirect);
      else if (result.verified) message = 'Passkey verified. Save your new password now.';
    });
  }
</script>

{#if mode === 'register' && signup !== 'true'}
  <p class="auth-access-note">Account creation is currently closed.</p>
{:else if !confirmed}
  {#if google === 'true' && (mode === 'register' || mode === 'login')}
    <a class="auth-google" href={'/auth/google?next=' + encodeURIComponent(next)}>
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5h6.6c3.86-3.55 6.09-8.78 6.09-14.67Z"
        /><path
          fill="#34A853"
          d="M24 44c5.51 0 10.13-1.83 13.51-4.87l-6.6-5c-1.83 1.23-4.17 1.97-6.91 1.97-5.32 0-9.83-3.59-11.44-8.43H5.75v5.16A20.4 20.4 0 0 0 24 44Z"
        /><path
          fill="#FBBC05"
          d="M12.56 27.67a12.2 12.2 0 0 1 0-7.34v-5.16H5.75a20 20 0 0 0 0 17.66l6.81-5.16Z"
        /><path
          fill="#EA4335"
          d="M24 11.9c3 0 5.69 1.03 7.81 3.06l5.86-5.86A19.6 19.6 0 0 0 24 4 20.4 20.4 0 0 0 5.75 15.17l6.81 5.16C14.17 15.49 18.68 11.9 24 11.9Z"
        />
      </svg><span>
        {mode === 'register' ? 'Sign up with Google' : 'Continue with Google'}
      </span>
    </a>
    <div class="auth-divider"><span>or use email</span></div>
  {/if}
  <form data-auth-form={mode} onsubmit={submit}>
    {#if mode === 'register'}<label>
        Name<input name="name" autocomplete="name" required maxlength="200" />
      </label>{/if}
    {#if ['login', 'register', 'forgot'].includes(mode)}
      <label>
        Email<input
          type="email"
          name="email"
          autocomplete={mode === 'login' ? 'username webauthn' : 'email'}
          required
          maxlength="320"
          bind:this={emailField}
          bind:value={email}
        />
      </label>
    {/if}
    {#if ['login', 'register', 'reset'].includes(mode)}
      <label>
        {mode === 'reset' ? 'New password' : 'Password'}<input
          type="password"
          name="password"
          autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          minlength={mode === 'login' ? undefined : 15}
          maxlength="128"
        />
      </label>
    {/if}
    {#if mode === 'login'}<a class="auth-forgot" href="/forgot-password">
        Forgot password?
      </a>{/if}
    {#if mode === 'register'}<p class="auth-access-note">
        Use at least 15 characters. You will receive an email to verify your account.
      </p>{/if}
    {#if mode === 'mfa' || mode === 'reset'}<label>
        Authenticator or recovery code{mode === 'reset' ? ', if enabled' : ''}<input
          name="code"
          autocomplete="one-time-code"
          required={mode === 'mfa'}
        />
      </label>{/if}
    {#if mode === 'verify'}<p>
        Confirm this email address to finish creating your account.
      </p>{/if}
    <button class="primary" disabled={busy}>{labels[mode]}</button>
  </form>
  {#if mode === 'mfa' || mode === 'reset' || (mode === 'login' && email && emailField?.validity.valid)}
    <button class="auth-passkey" data-auth-passkey disabled={busy} onclick={useKey}>
      {mode === 'login'
        ? 'Sign in with a passkey'
        : mode === 'reset'
          ? 'Verify with a passkey instead'
          : 'Use a passkey'}
    </button>
  {/if}
{/if}
<p
  data-auth-notice
  role="status"
  aria-live="polite"
  class:error={failure}
  class:auth-confirmation={confirmed}
>
  {#if confirmed}<Icon name="inbox" />{/if}
  <span>{message}</span>
  {#if expired}<a href={'/signin?next=' + encodeURIComponent(next)}>Sign in again</a>{/if}
</p>
{#if mode === 'register' || mode === 'forgot' || mode === 'reset' || mode === 'verify' || mode === 'mfa'}
  <p class="auth-switch">
    Already have an account? <a href={'/signin?next=' + encodeURIComponent(next)}>
      Sign in
    </a>
  </p>
{:else if signup === 'true'}
  <p class="auth-switch">
    New to Todoer? <a href={'/signup?next=' + encodeURIComponent(next)}>
      Create an account
    </a>
  </p>
{:else}<p class="auth-access-note">Account creation is currently closed.</p>{/if}
