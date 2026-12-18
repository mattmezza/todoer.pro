<script>
  import { onMount } from 'svelte';
  import { setupPwa } from '../assets/pwa.js';
  import {
    appleMobile,
    install,
    promptInstall,
    suggestInstall,
  } from './install.svelte.js';

  let { scope } = $props();
  let update = $state(null);
  let applied = $state(false);

  onMount(() => {
    const controller = new AbortController();
    setupPwa(scope, {
      onLogout: () => location.replace('/signin'),
      onWaiting: (worker) => {
        update = worker;
        applied = false;
      },
      signal: controller.signal,
    });
    suggestInstall();
    return () => controller.abort();
  });

  function applyUpdate() {
    if (applied) {
      location.reload();
    } else {
      update.postMessage({ type: 'APPLY_UPDATE' });
      applied = true;
    }
  }
</script>

{#if install.notice}
  <section class="pwa-install-notice" role="status" aria-label="Install Todoer">
    <img src="/assets/icon192-v2.png" alt="" width="40" height="40" />
    <div>
      <strong>Keep Todoer close</strong>
      <p>
        {#if appleMobile}
          Choose Share → Add to Home Screen, then open Todoer from its icon. You can
          enable push notifications there too.
        {:else}
          Install Todoer for quick access from your Home Screen. Use Install app or Add to
          Home Screen in your browser menu.
        {/if}
      </p>
      {#if install.prompt}
        <button
          class="primary"
          type="button"
          data-install-app
          disabled={install.busy}
          onclick={promptInstall}
        >
          Install Todoer
        </button>
      {/if}
    </div>
    <button
      type="button"
      class="pwa-install-dismiss"
      aria-label="Dismiss installation suggestion"
      onclick={() => (install.notice = false)}
    >
      ×
    </button>
  </section>
{:else if update}
  <button type="button" class="secondary pwa-update" onclick={applyUpdate}>
    {applied ? 'Update active · reload when ready' : 'Update ready'}
  </button>
{/if}
