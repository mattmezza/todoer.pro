<script module>
  // Concurrent requests share one challenge. The original form stays mounted.
  let pending;
  let resolveSignIn = $state();

  export function reauthenticate() {
    return (pending ??= new Promise((resolve) => (resolveSignIn = resolve)));
  }
</script>

<script>
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';

  let popup = $state.raw();
  let problem = $state('');

  function finish(result) {
    popup?.close();
    popup = undefined;
    problem = '';
    resolveSignIn?.(result);
    resolveSignIn = pending = undefined;
  }

  function signIn() {
    popup = window.open(
      '/signin?next=' + encodeURIComponent('/today?reauth=complete'),
      'todoer-reauth',
      'popup,width=520,height=740',
    );
    problem = popup
      ? ''
      : 'Allow the sign-in popup for this site, then select Sign in again. Your work is still here.';
  }

  $effect(() => {
    const other = popup;
    if (!other) return;
    const timer = setInterval(() => {
      if (other.closed) {
        popup = undefined;
        return;
      }
      try {
        const url = other.location;
        if (
          url.origin !== location.origin ||
          url.pathname !== '/today' ||
          url.search !== '?reauth=complete'
        )
          return;
        const signedIn = other.document.querySelector('meta[name="account-id"]')?.content;
        const csrf = other.document.querySelector('meta[name="csrf-token"]')?.content;
        if (!signedIn || !csrf) return;
        if (signedIn !== document.querySelector('meta[name="account-id"]')?.content) {
          other.close();
          popup = undefined;
          problem = 'Sign in with the same account to continue this action.';
          return;
        }
        document.querySelector('meta[name="csrf-token"]').content = csrf;
        finish(csrf);
      } catch {
        // The identity provider is on another origin.
      }
    }, 500);
    return () => clearInterval(timer);
  });
</script>

{#if resolveSignIn}
  <Dialog
    title="Confirm it’s you"
    variant="quick-dialog confirmation-dialog reauth-dialog"
    customHeader
    aria-describedby="reauth-message"
    onclose={() => finish(false)}
  >
    <h2>
      <span class="modal-heading-icon"><Icon name="shield" /></span>Confirm it’s you
    </h2>
    <p id="reauth-message">
      {problem || 'Sign in again to continue this action. Your work will stay here.'}
    </p>
    <p class="reauth-hint" role="status">
      {popup
        ? 'Finish signing in in the other window to continue.'
        : 'A secure sign-in window will open.'}
    </p>
    <div class="confirmation-actions">
      <button type="button" onclick={() => finish(false)}>Cancel</button>
      <!-- svelte-ignore a11y_autofocus (primary action when the user opens the dialog) -->
      <button type="button" class="primary" autofocus disabled={!!popup} onclick={signIn}>
        {popup ? 'Waiting for sign-in…' : 'Sign in'}
      </button>
    </div>
  </Dialog>
{/if}
