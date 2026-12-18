<script>
  import Preferences from './Preferences.svelte';
  import Loading from '../Loading.svelte';
  import Welcome from './Welcome.svelte';

  let { path } = $props();
  const screen = $derived(
    path === '/admin' ? 'finance' : path.split('/').at(-1) || 'general',
  );
  const admin = $derived(path === '/admin' || path.startsWith('/admin/'));
  const titles = {
    settings: 'General settings',
    general: 'General settings',
    account: 'Account',
    appearance: 'Appearance',
    notifications: 'Notifications',
    devices: 'Devices',
    jobs: 'Delivery',
    security: 'Security',
    ai: 'AI',
    setup: 'AI setup',
    tools: 'Connected tools',
    usage: 'AI usage',
    billing: 'Billing',
    finance: 'Finance',
    access: 'AI access',
    models: 'Models and pricing',
    credits: 'Free credits',
    operations: 'Operations',
    audit: 'Audit history',
    email: 'Email',
  };
  const loaders = {
    ai: () => import('./AI.svelte'),
    setup: () => import('./AI.svelte'),
    billing: () => import('./Billing.svelte'),
    usage: () => import('./Usage.svelte'),
    devices: () => import('./Devices.svelte'),
    jobs: () => import('./Delivery.svelte'),
    security: () => import('./Security.svelte'),
    tools: () => import('./Tools.svelte'),
  };
  const panel = $derived(admin ? import('./Admin.svelte') : loaders[screen]?.());
  const preferenceScreen = $derived(screen === 'settings' ? 'general' : screen);
</script>

<svelte:head>
  <title>{path === '/welcome' ? 'Welcome' : titles[screen] || 'Settings'} · Todoer</title>
</svelte:head>

{#if path === '/welcome'}
  <Welcome />
{:else}
  <header class="planning-welcome"><h1>{titles[screen] || 'Settings'}</h1></header>
  <div class="settings-screen-content">
    {#if panel}
      {#await panel}
        <Loading label="Loading settings" />
      {:then entry}
        {@const Panel = entry.default}
        <Panel {screen} />
      {:catch}
        <p role="alert">Could not load this settings page.</p>
        <button type="button" class="secondary" onclick={() => location.reload()}>
          Reload
        </button>
      {/await}
    {:else if ['general', 'account', 'appearance', 'notifications'].includes(preferenceScreen)}
      <Preferences screen={preferenceScreen} />
    {:else}
      <p>This settings page could not be found.</p>
      <a href="/settings">Open settings</a>
    {/if}
  </div>
{/if}
