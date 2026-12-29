<script>
  import { onMount } from 'svelte';
  import {
    appState,
    answerQuestion,
    questions,
    reauthentication,
    refreshSession,
    refresh,
    resolveReauthentication,
    syncUrl,
    navigate,
    capture,
    toast,
  } from './state.svelte.js';
  import { route } from './routes.js';
  import { installedApp, offerInstall } from './install.svelte.js';
  import Pwa from './Pwa.svelte';
  import Playful from './settings/Playful.svelte';
  import Toast from './Toast.svelte';
  import Sidebar from './Sidebar.svelte';
  import Loading from './Loading.svelte';
  import Dialog from './Dialog.svelte';
  import {
    loadCaptureQueue,
    loadPendingCaptureView,
    syncCaptures,
  } from './tasks/capture-queue.js';

  let path = $derived(appState.url.pathname);
  let page = $derived(route(path)?.());
  let panel = $derived(appState.url.searchParams.get('task'));
  let width = $state(window.innerWidth);
  let welcome = $derived(path === '/welcome');
  let error = $state('');
  let events;
  let live = $state(false);
  async function start() {
    error = '';
    try {
      // Start the selected screen's module graph alongside the session request.
      // The await block below presents any import error after sign-in is verified.
      page?.catch(() => {});
      await refreshSession();
      if (!appState.session) return;
      const account = appState.session.account_id;
      void loadCaptureQueue(account)
        .then((count) => {
          if (count && navigator.onLine && account === appState.session?.account_id)
            return syncCaptures(account);
        })
        .catch(() => {});
      if (window.parent !== window) window.parent.postMessage('todoer-panel-ready', '*');
      if (!window.EventSource) return;
      events = new EventSource('/api/v1/events?after=' + appState.session.cursor);
      events.onopen = () => (live = true);
      events.onerror = () => (live = false);
      events.addEventListener('session-expired', () => {
        events.close();
        live = false;
        toast('Your session expired. Sign in again to save changes.');
      });
      events.addEventListener('changes', (event) => {
        const change = JSON.parse(event.data);
        if (!change.count && !change.resync) return;
        // The server can announce a new task before its capture response arrives.
        if (appState.captureSyncing) appState.changesDuringCapture = true;
        else refresh();
      });
    } catch (e) {
      error = e.message;
    }
  }
  onMount(() => {
    start();
    return () => events?.close();
  });
  $effect(() => {
    const list = path.startsWith('/lists/');
    const task = path.startsWith('/tasks/');
    document.body.className = [
      welcome ? 'welcome-page' : 'reference-list-page',
      !list && !task && !welcome ? 'planning-list-page' : '',
      path.startsWith('/settings') || path.startsWith('/admin') ? 'settings-page' : '',
      task ? 'dedicated-task-page' : '',
      appState.drawer ? 'navigation-open' : '',
      panel && !task ? 'planning-detail-open' : '',
      appState.taskDocked ? 'task-settings-docked-open' : '',
      panel || appState.taskDocked ? 'navigation-collapsed' : '',
      path === '/search' ? 'search-page' : '',
    ].join(' ');
    document.body.dataset.ready = String(!!appState.session);
    document.body.dataset.list = list ? path.split('/')[2] : '';
  });
  $effect(() => {
    document.body.dataset.connected = String(live);
  });
  $effect(() => {
    document.title =
      (path.split('/')[1] || 'Todoer').replace(/^./, (c) => c.toUpperCase()) +
      ' · Todoer';
  });
  function click(e) {
    const anchor = e.target.closest?.('a[href]');
    if (
      !anchor ||
      e.defaultPrevented ||
      e.button ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      anchor.target ||
      anchor.hasAttribute('download') ||
      anchor.hasAttribute('data-external')
    )
      return;
    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin || !route(url.pathname) || url.hash) return;
    e.preventDefault();
    navigate(url);
  }
  function keydown(e) {
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') {
      appState.drawer = false;
      return;
    }
    if (e.target.matches('input,textarea,select,[contenteditable=true]')) return;
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || e.key === '/') {
      e.preventDefault();
      appState.search = true;
    }
    if (e.key === 'q' && !e.metaKey && !e.altKey && !e.ctrlKey) {
      e.preventDefault();
      capture({ listId: document.body.dataset.list });
    }
  }
  function loadReauthentication() {
    return import('./Reauthentication.svelte').catch(() =>
      resolveReauthentication(false),
    );
  }
  function loadConfirmations() {
    return import('./Confirmations.svelte').catch(() => {
      answerQuestion(false);
      toast('Could not open the confirmation. Try again.');
    });
  }
</script>

<svelte:window
  bind:innerWidth={width}
  onclick={click}
  onpopstate={syncUrl}
  onbeforeinstallprompt={offerInstall}
  onappinstalled={installedApp}
  onkeydown={keydown}
  ononline={() => {
    appState.online = true;
    if (!appState.session) start();
    else if (appState.pendingCaptures.length) {
      appState.changesDuringCapture = true;
      void syncCaptures(appState.session.account_id).catch(() => {});
    } else refresh();
  }}
  onoffline={() => (appState.online = false)}
/>
{#if appState.session}
  {#if !welcome}
    <a class="skip" href="#main">Skip to content</a>
    <Sidebar {path} mobile={width <= 640} />
  {/if}
  <main
    id="main"
    tabindex="-1"
    data-corners={appState.session.prefs.corner_radius}
    data-progress-animation={appState.session.prefs.progress_animation}
    data-timezone={appState.session.prefs.timezone}
    data-workbench={['/plan', '/inbox'].includes(path) ? path.slice(1) : undefined}
    data-planning-today={['/today', '/upcoming', '/inbox', '/plan', '/search'].includes(
      path,
    )
      ? ''
      : undefined}
    inert={appState.drawer || (width <= 640 && !!panel && !path.startsWith('/tasks/'))}
  >
    {#if !appState.online}<p role="status">
        Offline · Saved tasks may be out of date.
      </p>{/if}
    {#key path}
      <svelte:boundary>
        {#await page}
          <Loading label="Loading page" />
        {:then screen}
          {@const Screen = screen.default}
          <Screen
            {path}
            id={decodeURIComponent(path.split('/')[2] || '')}
            view={path.split('/')[3]}
            settings={path.endsWith('/settings')}
          />
        {:catch err}
          <p role="alert">{err.message}</p>
          <button onclick={() => location.reload()}>Reload</button>
        {/await}
        {#snippet failed(err, reset)}
          <p role="alert">{err.message}</p>
          <button onclick={reset}>Try again</button>
        {/snippet}
      </svelte:boundary>
    {/key}
    {#if appState.pendingCaptures.length}
      {#await loadPendingCaptureView() then module}
        <module.default />
      {:catch}
        <p role="status">Captures are queued on this device.</p>
      {/await}
    {/if}
  </main>
  {#if panel && !path.startsWith('/tasks/')}
    {#key panel}
      {#await import('./tasks/Task.svelte')}
        <aside class="planning-detail-panel" aria-label="Task details">
          <Loading kind="task" label="Loading task" />
        </aside>
      {:then module}
        <module.default id={panel} panel />
      {:catch err}<p role="alert">{err.message}</p>{/await}
    {/key}
  {/if}
  {#if appState.capture}
    <Dialog
      title="Add a task"
      variant="capture-dialog"
      onclose={() => (appState.capture = null)}
    >
      {#await import('./tasks/Capture.svelte')}<Loading
          kind="form"
          label="Loading capture"
        />{:then module}
        <module.default {...appState.capture} onclose={() => (appState.capture = null)} />
      {:catch err}<p role="alert">{err.message}</p>{/await}
    </Dialog>
  {/if}
  {#if appState.search}
    <Dialog
      title="Quick search"
      data-search-dialog
      variant="search-omnibar"
      closeLabel="Close quick search"
      onclose={() => (appState.search = false)}
    >
      {#await import('./Search.svelte')}<Loading
          label="Loading search"
        />{:then module}<module.default modal />{:catch err}<p role="alert">
          {err.message}
        </p>{/await}
    </Dialog>
  {/if}
  {#key appState.session.account_id}
    <Pwa scope={appState.session.account_id} />
  {/key}
  <Playful />
  {#if questions.queue.length}
    {#await loadConfirmations() then confirmation}
      {#if confirmation}<confirmation.default />{/if}
    {/await}
  {/if}
  {#if appState.notice}
    {#key appState.notice}<Toast notice={appState.notice} />{/key}
  {/if}
{:else}
  <main class="mx-auto p-8">
    {#if error}<p role="alert">{error}</p>
      <button onclick={start}>Retry</button> <a href="/signin">Sign in</a>
    {:else}<Loading label="Opening Todoer" />{/if}
  </main>
{/if}
{#if reauthentication.active}
  {#await loadReauthentication() then challenge}
    {#if challenge}<challenge.default />{/if}
  {/await}
{/if}
