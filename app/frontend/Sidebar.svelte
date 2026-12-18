<script>
  import Dropdown from './Dropdown.svelte';
  import { onMount, tick } from 'svelte';
  import Loading from './Loading.svelte';
  import Icon from './Icon.svelte';
  import Dialog from './Dialog.svelte';
  import { api } from './api.js';
  import { appState, capture, refreshSession, toast } from './state.svelte.js';
  import { clearPwa } from '../assets/pwa.js';
  import { clearAccount } from './tasks/offline.js';
  let { path, mobile } = $props();
  let session = $derived(appState.session);
  let prefs = $derived(session.prefs);
  let list = $derived(
    path.startsWith('/lists/') &&
      session.lists.find((l) => l.reference === path.split('/')[2]),
  );
  let space = $derived(
    session.spaces.find(
      (s) =>
        s.id === list?.workspace_id ||
        [s.id, s.reference].some(
          (id) =>
            id &&
            [
              '/space/' + id,
              '/workspaces/' + id,
              '/workspaces/' + id + '/settings',
            ].includes(path),
        ),
    ),
  );
  let lists = $derived(
    session.lists.filter(
      (l) =>
        l.id !== session.inbox_id &&
        (space ? l.workspace_id === space.id : !l.workspace_id),
    ),
  );
  let accountOpen = $state(false),
    nav = $state(),
    about = $state(false),
    drag,
    saving = $state(false);
  let bell = $state(false),
    unread = $derived(appState.unread),
    arrived = $state(false),
    bellToggle = $state(),
    bellBox = $state();
  const primary = [
    ['inbox', 'Inbox', 'inbox'],
    ['today', 'Today', 'home'],
    ['plan', 'Plan', 'calendar'],
    ['recurring', 'Recurring', 'repeat'],
    ['review', 'Review', 'check'],
    ['trash', 'Trash', 'trash'],
  ];
  const settings = [
    ['settings', 'General', 'settings'],
    ['settings/appearance', 'Appearance', 'adjustments'],
    ['settings/account', 'Account', 'user'],
    ['settings/ai', 'AI', 'sparkles'],
    ['settings/ai/setup', 'Setup', 'adjustments'],
    ['settings/ai/usage', 'Usage', 'chart-bars'],
    ['settings/ai/tools', 'Connected tools', 'link'],
    ['settings/billing', 'Billing', 'credit-card'],
    ['settings/security', 'Security', 'shield'],
    ['settings/notifications', 'Notifications', 'bell'],
    ['settings/devices', 'Devices', 'computer-desktop'],
    ['settings/jobs', 'Jobs', 'paper-plane'],
  ];
  const admin = [
    ['admin/finance', 'Finance', 'chart-bars'],
    ['admin/access', 'Access', 'user'],
    ['admin/models', 'Models', 'sparkles'],
    ['admin/credits', 'Free credits', 'plus-circle'],
    ['admin/operations', 'Operations', 'settings'],
    ['admin/audit', 'Audit', 'clock'],
    ['admin/email', 'Email', 'paper-plane'],
  ];
  let latest,
    inFlight = false;
  async function count() {
    if (document.hidden || !navigator.onLine || inFlight) return;
    const before = appState.notificationsRevision;
    inFlight = true;
    try {
      const result = await api('/notifications?limit=1');
      if (before !== appState.notificationsRevision) return;
      if (latest != null && result.latest_id > latest && result.unread) {
        arrived = true;
        appState.notificationsRevision++;
      }
      latest = result.latest_id;
      appState.unread = result.unread;
    } catch {
      // A background badge refresh can retry on the next tick.
    } finally {
      inFlight = false;
    }
  }
  $effect(() => {
    if (navigator.setAppBadge) navigator.setAppBadge(unread).catch(() => {});
  });
  onMount(() => {
    count();
    const timer = setInterval(count, 20000);
    return () => clearInterval(timer);
  });
  const build = document.querySelector('meta[name="asset-base"]').content.split('/')[2];
  let palettes = $derived.by(() => {
    const colors = [
      ...new Set(
        session.lists
          .map((l) => l.color)
          .filter((c) => /^#[0-9a-f]{6}$/i.test(c))
          .map((c) => c.slice(1)),
      ),
    ];
    const urls = [];
    while (colors.length)
      urls.push('/palette/' + build + '/' + colors.splice(0, 128).join(','));
    return urls;
  });
  $effect(() => {
    appState.url;
    accountOpen = false;
    bell = false;
  });
  function quickAdd() {
    if (path === '/spaces') return;
    capture({ listId: list?.id });
  }
  function outside(e) {
    if (!bellBox?.contains(e.target)) bell = false;
  }
  function escape(e) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      if (bell) bellToggle.focus();

      accountOpen = false;
      bell = false;
      if (appState.drawer) document.getElementById('nav-toggle')?.focus();
    }
  }
  async function toggle() {
    appState.drawer = !appState.drawer;
    await tick();
    if (appState.drawer)
      (
        nav.querySelector('[aria-current="page"]') ||
        nav.querySelector('.primary-navigation a')
      )?.focus({ preventScroll: true });
    else document.getElementById('nav-toggle')?.focus({ preventScroll: true });
  }
  async function logout() {
    try {
      const response = await fetch('/logout', {
        method: 'POST',
        headers: {
          'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
        },
      });
      if (!response.ok) throw Error('Sign out failed. Please retry.');
      await Promise.allSettled([
        clearAccount(session.account_id),
        clearPwa(session.account_id),
      ]);
      location.replace('/signin');
    } catch (e) {
      toast(e.message);
    }
  }
  async function reorder(from, to) {
    const expected = session.favorites.map(({ id, kind }) => ({ id, kind }));
    if (saving || from == null || from === to || to < 0 || to >= expected.length) return;
    const order = expected.slice();
    order.splice(to, 0, ...order.splice(from, 1));
    saving = true;
    try {
      await api('/favorites/order', 'PUT', { expected, order });
      await refreshSession();
    } catch (e) {
      toast(e.message);
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  {#each palettes as href (href)}<link rel="stylesheet" {href} />{/each}
</svelte:head>
<svelte:window
  onpointerdown={outside}
  onkeydown={escape}
  ononline={count}
  onfocus={count}
/>
{#snippet links(items)}
  {#each items as [url, label, icon]}
    <a
      href={'/' + url}
      class="nav-link"
      class:active={path === '/' + url}
      class:nav-sub-link={url === 'settings/ai/setup' || url === 'settings/ai/usage'}
      aria-current={path === '/' + url ? 'page' : undefined}
      title={label}
    >
      <Icon name={icon} /><span class="nav-caption">{label}</span>
    </a>
  {/each}
{/snippet}
{#snippet dot(l)}
  <span
    aria-hidden="true"
    class={'list-dot badge-' + l.color}
    data-entity-color={l.color}
  >
    <span class="list-emoji">{l.emoji}</span>
  </span><span>#{l.slug || l.title}</span>
{/snippet}
<header class="mobile-header reference-mobile-bar" aria-label="Mobile navigation">
  <button
    id="nav-toggle"
    aria-label="Toggle navigation"
    aria-expanded={appState.drawer}
    aria-controls="navigation"
    onclick={toggle}
  >
    <Icon name="menu" /><span>Menu</span>
  </button>
  <button
    aria-label="Search"
    onclick={() => {
      appState.search = true;
      appState.drawer = false;
    }}
  >
    <Icon name="search" /><span>Search</span>
  </button>
  {#if path === '/spaces'}<a href="/spaces?add=space" aria-label="Add space">
      <Icon name="plus-circle" /><span>Add space</span>
    </a>
  {:else}<button aria-label="Add a task" class="mobile-add" onclick={quickAdd}>
      <Icon name="plus" /><span>Add</span>
    </button>{/if}
  <a
    href="/inbox"
    aria-label="Inbox"
    aria-current={path === '/inbox' ? 'page' : undefined}
  >
    <Icon name="inbox" /><span>Inbox</span>
  </a><a
    href="/today"
    aria-current={path === '/today' ? 'page' : undefined}
    aria-label="Today"
  >
    <Icon name="home" /><span>Today</span>
  </a>
</header>
{#if appState.drawer}<button
    class="navigation-backdrop"
    aria-label="Close navigation"
    onclick={toggle}
  ></button>{/if}
<aside
  bind:this={nav}
  id="navigation"
  inert={mobile && !appState.drawer}
  class="reference-sidebar"
  class:open={appState.drawer}
  data-font={prefs.font}
  data-theme={prefs.theme}
  aria-label="Main navigation"
>
  <a href="/inbox" class="brand todoer-logo" aria-label="Todoer Pro">
    <span class="todoer-logo-word">
      <span class="logo-expanded">todoer</span><span class="logo-collapsed">
        <img src="/assets/icon192-v2.png" width="32" height="32" alt="" />
      </span>
    </span><span class="todoer-logo-pro">pro</span>
  </a>
  {#if !path.startsWith('/admin') && path !== '/spaces'}
    <button
      type="button"
      class="desktop-add"
      aria-label="Quick add task"
      title="Add a task (Q)"
      aria-keyshortcuts="q"
      onclick={quickAdd}
    >
      <Icon name="plus" size={19} />
    </button>
  {/if}
  <div class="sidebar-scroll">
    {#if path.startsWith('/admin') && session.is_platform_admin}
      <div class="nav-heading">Admin</div>
      <nav aria-label="Admin" class="settings-navigation">{@render links(admin)}</nav>
    {:else}
      <nav class="primary-navigation">
        <button
          class="nav-link"
          data-open-search
          aria-label="Search"
          title="Search (/)"
          aria-keyshortcuts="/ Control+K Meta+K"
          onclick={() => {
            appState.search = true;
            appState.drawer = false;
          }}
        >
          <Icon name="search" /><span class="nav-caption">Search</span><kbd
            aria-hidden="true"
          >
            /
          </kbd>
        </button>
        {@render links(primary)}
      </nav>
      {#if path.startsWith('/settings')}
        <div class="nav-heading">Settings</div>
        <nav aria-label="Settings" class="settings-navigation">
          {@render links(settings)}
        </nav>
      {:else}
        {#if lists.length}
          <div class="nav-heading">Lists</div>
          <nav aria-label="Lists">
            {#each lists as item (item.id)}
              <a
                class="nav-link list-navigation"
                class:active={list?.id === item.id}
                aria-current={list?.id === item.id ? 'page' : undefined}
                href={'/lists/' + item.reference}
                title={item.title}
              >
                {@render dot(item)}
              </a>
            {/each}
          </nav>
        {/if}
        <a
          class="sidebar-add"
          aria-label={path === '/spaces' ? 'Add space' : 'Add list'}
          href={path === '/spaces'
            ? '/spaces?add=space'
            : space
              ? '/space/' + space.reference + '?add=list'
              : '/spaces?add=list'}
        >
          <Icon name="plus" /><span>{path === '/spaces' ? 'Add space' : 'Add list'}</span>
        </a>
        {#if prefs.show_favorites && session.favorites.length}
          <div class="nav-heading">Favorites</div>
          <nav aria-label="Favorites" data-favorite-order>
            {#each session.favorites as favorite, index (favorite.kind + favorite.id)}
              {@const item = (
                favorite.kind === 'list' ? session.lists : session.spaces
              ).find((l) => l.id === favorite.id)}
              {#if item}<a
                  class="nav-link list-navigation favorite-entry"
                  draggable="true"
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  data-favorite-id={favorite.id}
                  data-favorite-kind={favorite.kind}
                  href={(favorite.kind === 'list' ? '/lists/' : '/space/') +
                    item.reference}
                  title={favorite.title}
                  ondragstart={() => (drag = index)}
                  ondragend={() => (drag = null)}
                  ondragover={(e) => e.preventDefault()}
                  ondrop={(e) => {
                    e.preventDefault();
                    reorder(drag, index);
                  }}
                  onkeydown={(e) => {
                    if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault();
                      reorder(index, index + (e.key === 'ArrowUp' ? -1 : 1));
                    }
                  }}
                >
                  {#if favorite.kind === 'list'}{@render dot(item)}{:else}<span
                      class="list-dot favorite-space-avatar"
                    >
                      {favorite.title.slice(0, 1).toUpperCase()}
                    </span><span>@{favorite.title}</span>{/if}
                </a>{/if}
            {/each}
          </nav>
        {/if}
      {/if}
    {/if}
  </div>
  <Dropdown
    class="account-menu"
    bind:open={accountOpen}
    summary={{ 'aria-label': 'Open account and workspace menu' }}
  >
    {#snippet trigger()}
      <span class="avatar profile-avatar">
        <span>{session.user_name[0]?.toUpperCase()}</span>{#if session.avatar_url}<img
            src={session.avatar_url}
            width="32"
            height="32"
            alt=""
            referrerpolicy="no-referrer"
            onerror={(e) => (e.target.hidden = true)}
          />{/if}
      </span>
      <span class="account-caption">
        <strong>{session.user_name}</strong><small>
          {space ? '@' + space.slug : session.account_label}
        </small>
      </span><Icon name="chevrons" />
    {/snippet}
    <div class="account-menu-panel">
      <div class="nav-heading">Spaces</div>
      {#each session.spaces.slice(0, 10) as item (item.id)}<a
          class="space-switch-item"
          class:active={space?.id === item.id}
          href={'/space/' + item.reference}
        >
          @{item.slug}
        </a>{/each}
      <a href="/spaces"><Icon name="spaces" />All spaces…</a>
      <a href="/settings"><Icon name="settings" />Settings</a>
      {#if session.is_platform_admin}<a href="/admin"><Icon name="shield" />Admin</a>{/if}
      <button
        onclick={() => {
          about = true;
          accountOpen = false;
        }}
      >
        <Icon name="info" />About
      </button>
      <button id="logout" class="danger-text" onclick={logout}>
        <Icon name="logout" />Sign out
      </button>
    </div>
  </Dropdown>
</aside>
<div class="notification-bell" data-notification-bell bind:this={bellBox}>
  <button
    bind:this={bellToggle}
    class="notification-bell-toggle"
    class:has-unread={unread > 0}
    class:notification-arrived={arrived}
    onanimationend={() => (arrived = false)}
    aria-controls={bell ? 'notification-popover' : undefined}
    aria-expanded={bell}
    aria-label={unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'}
    data-notification-toggle
    onclick={() => (bell = !bell)}
  >
    <Icon name="bell" />{#if unread}<span
        class="notification-badge"
        data-notification-badge
      >
        {unread > 99 ? '99+' : unread}
      </span>{/if}
  </button>
  {#if bell}<section
      class="notification-popover"
      aria-label="Recent notifications"
      id="notification-popover"
    >
      {#await import('./Notifications.svelte')}<Loading label="Loading notifications" />
      {:then module}<module.default compact />
      {:catch e}<p role="alert">{e.message}</p>{/await}
    </section>{/if}
</div>
{#if about}
  <Dialog title="About Todoer" onclose={() => (about = false)}>
    {#await api('/capabilities')}<Loading label="Loading version" />{:then data}<p>
        Todoer Pro · {data.version}
      </p>{:catch error}<p>{error.message}</p>{/await}
    <a href="https://docs.todoer.pro" target="_blank" rel="noreferrer">Documentation</a>
  </Dialog>
{/if}
