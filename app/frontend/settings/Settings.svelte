<script>
  import Preferences from './Preferences.svelte';
  import Loading from '../Loading.svelte';
  import Welcome from './Welcome.svelte';
  import Icon from '../Icon.svelte';
  import { settingsLinks } from './screens.js';

  let { path } = $props();
  const navPath = $derived(path === '/settings/general' ? '/settings' : path);
  const screen = $derived(
    path === '/admin'
      ? 'finance'
      : navPath === '/settings'
        ? 'general'
        : path.split('/').at(-1),
  );
  const admin = $derived(path === '/admin' || path.startsWith('/admin/'));
  const adminTitles = {
    finance: 'Finance',
    access: 'AI access',
    models: 'Models and pricing',
    credits: 'Free credits',
    operations: 'Operations',
    audit: 'Audit history',
    email: 'Email',
  };
  const descriptions = {
    general: 'Set up your calendar, completion feedback, and Todoer on this device.',
    appearance: 'Choose your theme, typography, sidebar, and swipe actions.',
    account: 'Manage your profile and how you stay signed in.',
    ai: 'Manage task capture shortcuts and built-in AI preferences.',
    setup: 'Choose how Todoer connects and pays for built-in AI features.',
    usage: 'Review managed credit use and OpenRouter charges.',
    tools: 'Connect external agents, command-line tools, and integrations.',
    billing: 'Manage your Todoer credit balance, payments, and receipts.',
    security: 'Manage passwords, passkeys, and two-factor authentication.',
    notifications: 'Choose what you receive, how it reaches you, and when it can wait.',
    devices: 'Manage push notifications and review your registered devices.',
    jobs: 'Track reminders, summaries, and invitations as they’re sent.',
  };
  const titles = {
    settings: 'General settings',
    'settings/ai/setup': 'AI setup',
    'settings/ai/usage': 'AI usage',
  };
  const current = $derived(settingsLinks.find(([url]) => navPath === '/' + url));
  const title = $derived(
    admin
      ? adminTitles[screen] || 'Admin'
      : titles[current?.[0]] || current?.[1] || 'Settings',
  );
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
</script>

<svelte:head>
  <title>{path === '/welcome' ? 'Welcome' : title} · Todoer</title>
</svelte:head>

{#if path === '/welcome'}
  <Welcome />
{:else}
  <div class="settings-layout">
    <header class="settings-page-header">
      <nav class="settings-path" aria-label="Breadcrumb">
        {#if admin}
          <a href="/admin">Admin</a>
        {:else if screen === 'general'}
          <span>Settings</span>
        {:else}
          <a href="/settings">Settings</a>
          {#if path.startsWith('/settings/ai/')}
            <span aria-hidden="true">/</span>
            <a href="/settings/ai">AI</a>
          {/if}
        {/if}
      </nav>
      <div class="settings-page-heading">
        <span class="settings-page-icon">
          <Icon name={admin ? 'shield' : current?.[2] || 'settings'} size={26} />
        </span>
        <div>
          <h1>{title}</h1>
          {#if !admin && descriptions[screen]}<p>{descriptions[screen]}</p>{/if}
        </div>
      </div>
    </header>
    {#if !admin}
      <details class="settings-mobile-menu">
        <summary>
          <Icon name="list" size={17} /> Browse settings <Icon
            name="chevron-down"
            size={17}
          />
        </summary>
        <nav aria-label="Browse settings">
          {#each settingsLinks as [url, label, icon] (url)}
            <a href={'/' + url} aria-current={navPath === '/' + url ? 'page' : undefined}>
              <Icon name={icon} size={16} />{titles[url] || label}
            </a>
          {/each}
        </nav>
      </details>
    {/if}
    <div class="settings-screen-content">
      {#if panel}
        {#await panel}
          <Loading label="Loading settings" />
        {:then entry}
          {@const Panel = entry.default}
          <Panel {screen} />
        {:catch}
          <section class="settings-preference-card">
            <p role="alert">Could not load this settings page.</p>
            <button type="button" class="secondary" onclick={() => location.reload()}>
              Reload
            </button>
          </section>
        {/await}
      {:else if ['general', 'account', 'appearance', 'notifications'].includes(screen)}
        <Preferences {screen} />
      {:else}
        <section class="settings-preference-card">
          <p>This settings page could not be found.</p>
          <a href="/settings">Open settings</a>
        </section>
      {/if}
    </div>
  </div>
{/if}
