<script>
  import FormActions from '../FormActions.svelte';
  import { onMount } from 'svelte';
  import { install, promptInstall } from '../install.svelte.js';
  import { api } from '../api.js';
  import { appState } from '../state.svelte.js';
  import Icon from '../Icon.svelte';
  import Feedback from './Feedback.svelte';
  import CompletionSounds from './CompletionSounds.svelte';
  import { savePreferences, settingsAction, weekdays } from './actions.svelte.js';

  let { screen } = $props();
  const { status, run } = settingsAction();
  let prefs = $state();
  let account = $state();
  let duration = $state('thirty_days');
  let query = $state('');
  let searching = $state(false);
  let announcement = $state('');
  // Firefox can include UTC in the platform list. Keep one option per zone.
  const timezones = new Set(['UTC', ...(Intl.supportedValuesOf?.('timeZone') || [])]);
  const notificationFields = [
    ['inbox_due', 'Overdue tasks'],
    ['inbox_reminders', 'Scheduled reminders'],
    ['inbox_updates', 'Changes by others in shared lists and spaces'],
    ['email_opt_in', 'Email reminders and summaries'],
    ['daily_opt_in', 'Daily email summary'],
    ['push_daily_opt_in', 'Daily push summary'],
    ['weekly_opt_in', 'Weekly email summary'],
    ['push_weekly_opt_in', 'Weekly push summary'],
  ];
  const lists = $derived(
    (appState.session?.lists || []).map((list) => ({
      ...list,
      space:
        appState.session?.spaces.find((space) => space.id === list.workspace_id)?.title ||
        (list.workspace_id ? 'Shared with you' : 'Personal lists'),
    })),
  );
  const matches = $derived(
    lists
      .filter(
        (list) =>
          !prefs?.list_opt_out.includes(list.id) &&
          (list.title + ' ' + list.space)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )
      .slice(0, 8),
  );

  function load() {
    return run(async () => {
      if (screen === 'account') {
        account = await api('/account/settings');
        duration = account.session_until_sign_out ? 'until_sign_out' : 'thirty_days';
      } else {
        prefs = await api('/notification-preferences');
      }
    });
  }
  onMount(() => {
    load();
  });

  function submit(event, keys, message) {
    event.preventDefault();
    const patch = Object.fromEntries(keys.map((key) => [key, prefs[key]]));
    if ('quiet_start' in patch) {
      patch.quiet_start ||= null;
      patch.quiet_end ||= null;
    }
    run(async () => {
      prefs = await savePreferences(patch);
    }, message);
  }
  function savePlay(event) {
    const input = event.currentTarget;
    const changed = input.type === 'checkbox' ? input.checked : input.value;
    run(async () => {
      const result = await savePreferences({
        fun_animations: prefs.fun_animations,
        fun_animation: prefs.fun_animation,
        [input.name]: changed,
      });
      prefs.fun_animations = result.fun_animations;
      prefs.fun_animation = result.fun_animation;
    }, 'Animation preference saved.');
  }
  function saveDuration(event) {
    event.preventDefault();
    run(
      () => api('/account/session-duration', 'PUT', { duration }),
      'Sign-in preference saved.',
    );
  }
  function mute(list) {
    prefs.list_opt_out = [...prefs.list_opt_out, list.id];
    announcement = list.title + ' muted. Save notification preferences to apply.';
    searching = false;
    query = '';
  }
  function unmute(list) {
    prefs.list_opt_out = prefs.list_opt_out.filter((id) => id !== list.id);
    announcement = list.title + ' unmuted. Save notification preferences to apply.';
  }
</script>

{#if screen === 'account'}
  <section class="settings-preference-card account-profile">
    <span class="avatar profile-avatar">
      <span>{appState.session?.user_name?.slice(0, 1)}</span>
      {#if appState.session?.avatar_url}<img
          src={appState.session.avatar_url}
          alt=""
          referrerpolicy="no-referrer"
        />{/if}
    </span>
    <div>
      <h2>{appState.session?.user_name}</h2>
      <p class="muted">{appState.session?.account_id}</p>
    </div>
  </section>
  <section class="settings-preference-card">
    <h2>Sign-in &amp; access</h2>
    {#if account && account.session_until_sign_out != null}
      <form class="entry-form" onsubmit={saveDuration}>
        <label>
          Stay signed in on this browser
          <select name="duration" bind:value={duration} disabled={status.busy}>
            <option value="thirty_days">30 days</option>
            <option value="until_sign_out">Until I sign out</option>
          </select>
        </label>
        <p class="muted">
          With “Until I sign out” selected, visit Todoer periodically to keep this browser
          signed in.
        </p>
        <div>
          <FormActions submitLabel="Save sign-in preference" busy={status.busy} />
        </div>
      </form>
    {/if}
    <a class="settings-destination" href="/settings/security">
      <Icon name="shield" /><span>
        Security<small>Passwords, passkeys, and two-factor authentication</small>
      </span><span aria-hidden="true">→</span>
    </a>
    <a class="settings-destination" href="/settings/devices">
      <Icon name="computer-desktop" /><span>
        Devices<small>Manage notification access on your devices</small>
      </span><span aria-hidden="true">→</span>
    </a>
  </section>
{:else if prefs && screen === 'general'}
  <section class="settings-preference-card">
    <h2>Inbox</h2>
    <form
      class="entry-form"
      onsubmit={(event) =>
        submit(event, ['auto_settle_completed'], 'Inbox preference saved.')}
    >
      <label class="play-preference-toggle">
        <input
          type="checkbox"
          class="toggle"
          bind:checked={prefs.auto_settle_completed}
        />
        Automatically settle completed tasks
      </label>
      <p class="muted">
        Completed tasks leave the Inbox. Reopen a task to bring it back unless you settled
        it manually.
      </p>
      <FormActions submitLabel="Save Inbox preference" busy={status.busy} />
    </form>
  </section>
  <section class="settings-preference-card">
    <h2>Calendar</h2>
    <form
      class="entry-form"
      onsubmit={(event) =>
        submit(event, ['timezone', 'week_start'], 'Calendar preferences saved.')}
    >
      <div class="settings-field-grid">
        <label>
          Timezone<input
            name="timezone"
            bind:value={prefs.timezone}
            list="account-timezones"
            autocomplete="off"
            required
          />
        </label>
        <datalist id="account-timezones">
          {#each timezones as zone (zone)}<option value={zone}></option>{/each}
        </datalist>
        <label>
          Week starts on<select name="week_start" bind:value={prefs.week_start}>
            {#each weekdays as day, index (day)}<option value={index + 1}>
                {day}
              </option>{/each}
          </select>
        </label>
      </div>
      <p class="muted">Planning ranges use this timezone and first day of the week.</p>
      <FormActions submitLabel="Save preferences" busy={status.busy} />
    </form>
  </section>
  <CompletionSounds
    {prefs}
    busy={status.busy}
    onsave={(field, value) =>
      run(async () => {
        const saved = await savePreferences({ [field]: value });
        prefs[field] = saved[field];
      }, 'Task sound saved.')}
  />
  <section class="settings-preference-card" data-play-preferences>
    <h2>Animation</h2>
    <label class="play-preference-toggle">
      <input
        type="checkbox"
        class="toggle"
        name="fun_animations"
        checked={prefs.fun_animations}
        onchange={savePlay}
        disabled={status.busy}
      /> Show playful animation
    </label>
    {#if prefs.fun_animations}
      <label>
        Animation
        <select
          name="fun_animation"
          value={prefs.fun_animation}
          onchange={savePlay}
          disabled={status.busy}
        >
          <option value="tasks">The impossible to-do list</option><option value="cards">
            Floating cards
          </option><option value="chase">The elusive task</option>
        </select>
      </label>
    {/if}
  </section>
  <div class="settings-extras">
    <section class="settings-preference-card settings-extra-card">
      <div class="settings-extra-icon"><Icon name="download" /></div>
      <div class="settings-extra-body">
        <h2>Install Todoer</h2>
        <p data-install-status aria-live="polite">
          {#if install.installed}
            Todoer is installed and opens as its own app.
          {:else if install.failed}
            Use your browser’s Add to Home Screen option to install Todoer.
          {:else}
            Use your browser’s “Install app” or “Add to Home Screen” option for quicker
            access.
          {/if}
        </p>
        {#if install.prompt}
          <button
            type="button"
            class="settings-extra-action"
            data-install-app
            disabled={install.busy}
            onclick={promptInstall}
          >
            Install Todoer
          </button>
        {/if}
        <details class="settings-install-help">
          <summary>How to install</summary>
          <p>
            <strong>iPhone &amp; iPad</strong> Choose Share → Add to Home Screen, then open
            Todoer from its icon.
          </p>
          <p>
            <strong>Android &amp; desktop</strong> Choose Install app or Add to Home Screen
            in your browser menu.
          </p>
        </details>
      </div>
    </section>
    <section class="settings-preference-card settings-extra-card">
      <div class="settings-extra-icon"><Icon name="star" /></div>
      <div class="settings-extra-body">
        <h2>Welcome setup</h2>
        <p>Revisit the welcome to personalize your default space and list.</p>
        <a class="settings-extra-action" href="/welcome">Open welcome setup →</a>
      </div>
    </section>
  </div>
{:else if prefs && screen === 'appearance'}
  <form
    class="appearance-fonts"
    onsubmit={(event) =>
      submit(
        event,
        [
          'theme',
          'font',
          'corner_radius',
          'progress_animation',
          'show_favorites',
          'swipe_left',
          'swipe_right',
        ],
        'Appearance saved.',
      )}
  >
    <section class="settings-preference-card">
      <h2>Theme</h2>
      <label>
        Color scheme<select name="theme" bind:value={prefs.theme}>
          <option value="system">Use device setting</option><option value="light">
            Light
          </option><option value="dark">Dark</option>
        </select>
      </label>
    </section>
    <section class="settings-preference-card">
      <h2 id="appearance-corners-heading">Corner radius</h2>
      <fieldset class="corner-choices" aria-labelledby="appearance-corners-heading">
        {#each [['none', 'None', 0], ['small', 'Small', 4], ['medium', 'Medium', 9], ['large', 'Large', 15]] as [radius, label, size] (radius)}
          <label>
            <input
              type="radio"
              name="corner_radius"
              value={radius}
              bind:group={prefs.corner_radius}
            />
            <span
              class="corner-sample"
              style:border-radius={`${size}px`}
              aria-hidden="true"
            ></span>
            <span>{label}</span>
          </label>
        {/each}
      </fieldset>
    </section>
    <section class="settings-preference-card">
      <h2 id="appearance-font-heading">Font</h2>
      <fieldset class="settings-field-grid" aria-labelledby="appearance-font-heading">
        {#each [['inter', 'Inter'], ['geist', 'Geist']] as [font, label] (font)}
          <label class={'appearance-font appearance-' + font}>
            <span class="appearance-font-name">
              <input
                type="radio"
                name="font"
                value={font}
                bind:group={prefs.font}
              />{label}
            </span>
            <p>Make room for what matters.</p>
            <small>Your spaces, lists and everyday plans. Aa Bb Cc 0123456789</small>
          </label>
        {/each}
      </fieldset>
    </section>
    <section class="settings-preference-card">
      <h2>Motion</h2>
      <label>
        Progress bar animation
        <select
          name="progress_animation"
          bind:value={prefs.progress_animation}
          aria-describedby="progress-animation-hint"
        >
          <option value="never">Never</option>
          <option value="5s">Every 5 seconds</option>
          <option value="15s">Every 15 seconds</option>
          <option value="30s">Every 30 seconds</option>
          <option value="45s">Every 45 seconds</option>
          <option value="60s">Every minute</option>
          <option value="continuous">Continuously</option>
        </select>
      </label>
      <p class="muted" id="progress-animation-hint">
        Sets how often the highlight sweeps across filled progress bars. Reduce Motion on
        your device turns off the highlight.
      </p>
    </section>
    <section class="settings-preference-card">
      <h2>Sidebar</h2>
      <label>
        <input
          type="checkbox"
          class="toggle"
          name="show_favorites"
          bind:checked={prefs.show_favorites}
        /> Show favorites in the sidebar
      </label>
    </section>
    <section class="settings-preference-card">
      <h2>Task swipe actions</h2>
      <p class="muted">
        On touchscreens, swipe a task to act on it. You can undo completed or archived
        tasks.
      </p>
      <div class="settings-field-grid">
        {#each [['swipe_left', 'Swipe left'], ['swipe_right', 'Swipe right']] as [key, label] (key)}
          <label>
            {label}<select name={key} bind:value={prefs[key]}>
              <option value="archive">Archive</option><option value="complete">
                Complete
              </option><option value="none">Do nothing</option>
            </select>
          </label>
        {/each}
      </div>
    </section>
    <div>
      <FormActions submitLabel="Save appearance" busy={status.busy} />
    </div>
  </form>
{:else if prefs && screen === 'notifications'}
  <form
    class="notification-preferences"
    onsubmit={(event) =>
      submit(
        event,
        [
          ...notificationFields.map(([key]) => key),
          'daily_time',
          'weekly_time',
          'weekly_day',
          'quiet_start',
          'quiet_end',
          'list_opt_out',
        ],
        'Notification preferences saved.',
      )}
  >
    <section class="settings-preference-card">
      <h2>In-app notifications</h2>
      <p>Your bell and notification center work even when push is off.</p>
      {#each notificationFields.slice(0, 3) as [key, label] (key)}
        <label class="notification-check">
          <input
            type="checkbox"
            class="toggle"
            name={key}
            bind:checked={prefs[key]}
          />{label}
        </label>
      {/each}
    </section>
    <section class="settings-preference-card">
      <h2>Push notifications</h2>
      <p>Manage devices and choose whether task details can appear in push previews.</p>
      <a class="secondary" href="/settings/devices">Manage push devices…</a>
    </section>
    <section class="settings-preference-card">
      <h2>Email &amp; summaries</h2>
      <p>To get a reminder email for a task, schedule a reminder and choose Email.</p>
      {#each notificationFields.slice(3) as [key, label] (key)}
        <label class="notification-check">
          <input
            type="checkbox"
            class="toggle"
            name={key}
            bind:checked={prefs[key]}
          />{label}
        </label>
      {/each}
      <div class="notification-fields">
        <label>
          Daily summary time<input
            type="time"
            name="daily_time"
            bind:value={prefs.daily_time}
            required
          />
        </label><label>
          Weekly summary time<input
            type="time"
            name="weekly_time"
            bind:value={prefs.weekly_time}
            required
          />
        </label>
      </div>
      <label>
        Weekly summary day<select name="weekly_day" bind:value={prefs.weekly_day}>
          {#each weekdays as day, index (day)}<option value={index + 1}>
              {day}
            </option>{/each}
        </select>
      </label>
    </section>
    <section class="settings-preference-card">
      <h2>Timing &amp; quiet hours</h2>
      <p>
        Times use <strong>{prefs.timezone}</strong>.
        <a href="/settings/general">Change in General settings…</a>
      </p>
      <div class="notification-fields">
        <label>
          Quiet from<input
            type="time"
            name="quiet_start"
            bind:value={prefs.quiet_start}
          />
        </label><label>
          Until<input type="time" name="quiet_end" bind:value={prefs.quiet_end} />
        </label>
      </div>
      <p>
        Quiet hours delay email and push. Notifications still arrive silently in your
        inbox. Clear both times to turn quiet hours off. Equal times mute delivery all
        day.
      </p>
    </section>
    <section class="settings-preference-card muted-lists-card">
      <h2>Muted lists</h2>
      <p>Silence notifications from the lists you choose.</p>
      <div class="muted-list-search">
        <Icon name="search" /><input
          type="search"
          aria-label="Find a list to mute"
          placeholder="Find a list to mute…"
          autocomplete="off"
          bind:value={query}
          onfocus={() => (searching = true)}
          oninput={() => (searching = true)}
          onkeydown={(event) => {
            if (event.key === 'Escape') searching = false;
          }}
        />
      </div>
      {#if searching}
        <div class="mute-search-results">
          {#each matches as list (list.id)}
            <button
              type="button"
              aria-label={'Mute ' + list.title}
              onclick={() => mute(list)}
            >
              <span class="muted-list-name">
                <strong>{list.title}</strong><small>{list.space}</small>
              </span><span class="mute-list-action">Mute</span>
            </button>
          {:else}<p>No matching lists.</p>{/each}
        </div>
      {/if}
      <div class="muted-list-selection">
        {#each lists.filter( (list) => prefs.list_opt_out.includes(list.id) ) as list (list.id)}
          <div class="muted-list-row">
            <Icon name="bell" /><span class="muted-list-name">
              <strong>{list.title}</strong><small>{list.space}</small>
            </span><button
              type="button"
              aria-label={'Unmute ' + list.title}
              onclick={() => unmute(list)}
            >
              Unmute
            </button>
          </div>
        {:else}<p class="muted-list-empty">No muted lists.</p>{/each}
      </div>
      <span class="sr-only" role="status">{announcement}</span>
    </section>
    <div>
      <FormActions submitLabel="Save notification preferences" busy={status.busy} />
    </div>
  </form>
{/if}
<Feedback kind={!prefs && !account ? 'form' : 'spinner'} {status} />
{#if status.error && !prefs && !account}<button onclick={load}>Retry loading</button>{/if}
