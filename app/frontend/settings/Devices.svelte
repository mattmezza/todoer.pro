<script>
  import { onMount } from 'svelte';
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
  import Feedback from './Feedback.svelte';
  import { settingsAction, dateTime } from './actions.svelte.js';

  const { status, run } = settingsAction();
  let available = $state();
  let settings = $state({ devices: [], opt_in: false, show_task_details: false });
  let registration = $state.raw();
  let subscription = $state.raw();
  let connected = $state();
  let publicKey = '';
  let pending;
  let label = $state('This browser');
  let support = $state('');
  let testAvailable = $state(false);
  const path = '/push/devices';

  async function bounded(operation, message, timeout = 30000) {
    let timer;
    try {
      return await Promise.race([
        operation,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error(message)), timeout);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  function load() {
    return run(async () => {
      available = (await api('/account/settings')).push_available;
      if (!available) return;
      settings = await api(path);
      if (
        /iPad|iPhone|iPod/.test(navigator.userAgent) &&
        !matchMedia('(display-mode: standalone)').matches &&
        !navigator.standalone
      ) {
        support =
          'Use Share → Add to Home Screen, then open Todoer from its icon to enable notifications.';
        return;
      }
      if (
        !isSecureContext ||
        !navigator.serviceWorker ||
        !window.PushManager ||
        !window.Notification
      ) {
        support =
          'This browser cannot enable Web Push here. Use HTTPS and a supported browser.';
        return;
      }
      if (Notification.permission === 'denied') {
        support =
          'Notifications are blocked in browser settings. Allow them there, then refresh.';
        return;
      }
      const key = await api('/push/key');
      if (!key.available || !key.public_key) return;
      publicKey = key.public_key;
      const worker = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      registration = worker.active
        ? worker
        : await bounded(
            navigator.serviceWorker.ready,
            'Service worker activation timed out.',
            8000,
          );
      testAvailable = Notification.permission === 'granted';
      subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(subscription.endpoint),
        );
        const hash = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        connected = settings.devices.find((device) => device.endpoint_hash === hash);
        if (connected) label = connected.label;
      }
    });
  }
  onMount(load);

  function enable() {
    run(async () => {
      if (!subscription && !pending) {
        const bytes = Uint8Array.from(
          atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')),
          (char) => char.charCodeAt(0),
        );
        pending = registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        });
        pending.catch(() => {
          pending = undefined;
        });
      }
      subscription ||= await bounded(
        pending,
        'The browser push service did not respond. Try again after checking your browser settings.',
      );
      pending = undefined;
      const { endpoint, keys } = subscription.toJSON();
      connected = await api(path, 'POST', {
        endpoint,
        keys,
        label: label.trim() || 'This browser',
      });
      testAvailable = Notification.permission === 'granted';
      settings = await api(path);
    }, 'Notifications enabled in this browser.');
  }
  function disable(id, unsubscribe = false) {
    run(async () => {
      if (id) await api(path + '/' + encodeURIComponent(id), 'DELETE');
      if (connected?.id === id) connected = undefined;
      settings = await api(path);
      if (unsubscribe && subscription) {
        if (!(await subscription.unsubscribe()))
          throw Error(
            'Server delivery stopped. The browser could not remove its subscription.',
          );
        subscription = undefined;
      }
    }, 'Device disabled.');
  }
  function savePreference(event, key) {
    const input = event.currentTarget;
    const checked = input.checked;
    run(async () => {
      try {
        await api('/push/preferences', 'PUT', { [key]: checked });
        settings[key] = checked;
      } finally {
        input.checked = settings[key];
      }
    }, 'Push preference saved.');
  }
</script>

<section class="settings-preference-card">
  <div class="settings-card-heading">
    <span class="settings-card-icon"><Icon name="computer-desktop" /></span>
    <div>
      <h2>This browser</h2>
      <p class="muted">Get reminders when Todoer is closed.</p>
    </div>
  </div>
  {#if available === false}<p>
      Push notifications aren’t available on this installation yet.
    </p>
  {:else if available}
    {#if support}<p>{support}</p>{/if}
    {#if registration}
      <div class="device-browser-actions">
        {#if !connected?.active || !connected?.session_live}<button
            class="primary"
            type="button"
            disabled={status.busy}
            onclick={enable}
          >
            Enable notifications
          </button>{:else}<p>Notifications are enabled in this browser.</p>{/if}
        {#if subscription}<button
            class="secondary"
            type="button"
            disabled={status.busy}
            onclick={() => disable(connected?.id, true)}
          >
            Disable this browser
          </button>{/if}
        {#if testAvailable}<button
            class="secondary"
            type="button"
            disabled={status.busy}
            onclick={() =>
              run(
                () =>
                  bounded(
                    registration.showNotification('Todoer test notification', {
                      body: 'This is a local browser notification.',
                      tag: 'todoer-local-test',
                    }),
                    'The browser could not display the test notification.',
                  ),
                'Test notification requested for local display only. Check your system notification settings.',
              )}
          >
            Test notification
          </button>{/if}
      </div>
      <details class="device-name-option">
        <summary>Device name <span class="muted">· optional</span></summary><label>
          Name<input maxlength="100" autocomplete="off" bind:value={label} />
        </label>
      </details>
    {/if}
    <label class="settings-check device-account-toggle">
      <input
        type="checkbox"
        class="toggle"
        checked={settings.opt_in}
        onchange={(event) => savePreference(event, 'opt_in')}
        disabled={status.busy}
      /><span>
        Allow push notifications on my devices<small>
          Turn off to pause push delivery everywhere.
        </small>
      </span>
    </label>
    <label class="settings-check device-account-toggle">
      <input
        type="checkbox"
        class="toggle"
        checked={settings.show_task_details}
        onchange={(event) => savePreference(event, 'show_task_details')}
        disabled={status.busy}
      /><span>
        Show task details in push notifications<small>
          Task names, planned dates and deadlines may appear on the lock screen of any
          enabled device.
        </small>
      </span>
    </label>
  {/if}
  <Feedback {status} />
  {#if status.error && !registration}<button onclick={load}>Retry loading</button>{/if}
</section>
<section class="settings-preference-card device-registry">
  <div class="settings-card-heading">
    <span class="settings-card-icon"><Icon name="bell" /></span>
    <div>
      <h2>Registered devices</h2>
      <p class="muted">Choose where Todoer can reach you.</p>
    </div>
  </div>
  {#each settings.devices as device (device.id)}
    <article class="device-entry">
      <Icon name="computer-desktop" />
      <div class="device-entry-info">
        <h3>{device.label}</h3>
        <span
          class:delivery-success={device.active && device.session_live}
          class="delivery-badge"
        >
          {!device.active ? 'Disabled' : !device.session_live ? 'Signed out' : 'Enabled'}
        </span><small>Added {dateTime(device.created_at)}</small>
      </div>
      {#if device.active}<button
          class="device-revoke"
          type="button"
          disabled={status.busy}
          onclick={() => disable(device.id, connected?.id === device.id)}
        >
          Disable
        </button>{/if}
    </article>
  {:else}<div class="settings-empty">
      <Icon name="computer-desktop" /><strong>No devices yet</strong>
      <p>Enable notifications in a browser to add it here.</p>
    </div>{/each}
</section>
<div class="settings-footer-help">
  <a href="/settings/notifications">Choose notifications &amp; quiet hours →</a>
  <details>
    <summary>How device notifications work</summary>
    <p>
      Signing out stops new deliveries for devices linked to that sign-in. Your browser
      and system settings control how previews are displayed.
    </p>
  </details>
</div>
