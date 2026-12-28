<script>
  import { tick, untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, navigate } from './state.svelte.js';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import EmptyState from './EmptyState.svelte';
  import PageHeader from './PageHeader.svelte';
  import { scheduleLabel } from './tasks/task-actions.js';

  let { compact = false } = $props();
  let unread = $state(false),
    kind = $state(''),
    result = $state(),
    pending = $state(true),
    saving = $state(false),
    error = $state('');
  let request, retry, focusAfterRead;
  const settings = '/settings/notifications';
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
  let unreadLabel = $derived(
    appState.unread ? appState.unread + ' unread' : 'No unread notifications',
  );

  let groups = $derived.by(() => {
    const today = dateFormat.format(new Date());
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const previous = dateFormat.format(yesterday);
    const groups = [];
    for (const item of result?.items || []) {
      const date = new Date(item.created_at * 1000);
      const day = dateFormat.format(date);
      const label = compact
        ? ''
        : day === today
          ? 'Today'
          : day === previous
            ? 'Yesterday'
            : day;
      if (groups.at(-1)?.label !== label) groups.push({ id: item.id, label, items: [] });
      groups.at(-1).items.push({ item, date, day });
    }
    return groups;
  });

  $effect(() => {
    appState.notificationsRevision;
    unread;
    kind;
    untrack(() => load());
    return () => request?.abort();
  });

  async function load(append = false) {
    request?.abort();
    const controller = (request = new AbortController());
    pending = true;
    error = '';
    try {
      const params = new URLSearchParams({ unread, limit: compact ? 5 : 25 });
      if (kind) params.set('kind', kind);
      if (append) params.set('before', result.next_cursor);
      const value = await api(
        '/notifications?' + params,
        'GET',
        undefined,
        {},
        controller.signal,
      );
      if (controller.signal.aborted) return;
      appState.unread = value.unread;
      result = append ? { ...value, items: [...result.items, ...value.items] } : value;
    } catch (e) {
      if (!controller.signal.aborted) {
        error = e.message;
        retry = () => load(append);
      }
    } finally {
      if (!controller.signal.aborted) {
        pending = false;
        if (focusAfterRead) {
          // The unread filter is disabled while reloading the rows.
          const target = focusAfterRead;
          focusAfterRead = null;
          await tick();
          if (document.activeElement === document.body)
            target.focus({ preventScroll: true });
        }
      }
    }
  }

  async function read(item, open = false, focusTarget) {
    if (!open && (pending || saving)) return;
    const origin = appState.url;
    const target = item && '/tasks/' + encodeURIComponent(item.task_reference);
    if (open && !item.unread) return navigate(target);
    if (saving) return;
    saving = true;
    error = '';
    try {
      await api('/notifications/read', 'POST', {
        through: result.latest_id,
        id: item?.id,
      });
      focusAfterRead = focusTarget;
      appState.notificationsRevision++;
      if (open && appState.url === origin) navigate(target);
    } catch (e) {
      error = e.message;
      retry = () => read(item, open, focusTarget);
    } finally {
      saving = false;
    }
  }
</script>

{#snippet markAll()}
  <button
    type="button"
    class="quiet notification-mark-all"
    data-notification-read-all
    disabled={pending || saving || !result?.unread}
    onclick={() => read()}
  >
    <Icon name="check" size={16} /> Mark all as read
  </button>
{/snippet}

{#snippet settingsLink()}
  <a
    href={settings}
    class={compact ? 'discovery-icon-button' : 'page-action'}
    aria-label="Notification settings"
    title="Notification settings"
  >
    <Icon name="settings" size={18} />
    {#if !compact}<span class="notification-settings-label">Settings</span>{/if}
  </a>
{/snippet}

{#snippet notice(item, date, day)}
  <article class="notification-item" class:unread={item.unread}>
    <a
      class="notification-link"
      href={'/tasks/' + encodeURIComponent(item.task_reference)}
      onclick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        read(item, true);
      }}
    >
      <span class="discovery-mark">
        <Icon
          name={item.kind === 'due'
            ? 'clock'
            : item.kind === 'reminder'
              ? 'bell'
              : 'edit'}
          size={18}
        />
      </span>
      <span class="notification-text">
        <span class="notification-summary">
          <strong class="priority-title" data-priority={item.priority}>
            {item.title}
          </strong>
          <time
            datetime={date.toISOString()}
            title={day + ' · ' + timeFormat.format(date)}
          >
            {compact ? day + ' · ' : ''}{timeFormat.format(date)}
          </time>
        </span>
        <span class="notification-meta">
          {#if item.unread}
            <span class="notification-dot" aria-hidden="true"></span>
            <span class="sr-only">Unread.</span>
          {/if}
          {item.kind === 'due'
            ? 'Overdue'
            : item.kind === 'reminder'
              ? 'Reminder'
              : (item.actor_name || 'Someone') + ' updated a task'}
          {#if item.list_title}<span aria-hidden="true"> · </span>{item.list_title}{/if}
        </span>
        {#if item.planned || item.due}
          <span class="notification-meta">
            {#if item.planned}Planned {scheduleLabel(item.planned)}{/if}
            {#if item.planned && item.due}<span aria-hidden="true"> · </span>{/if}
            {#if item.due}Due {scheduleLabel(item.due)}{/if}
          </span>
        {/if}
      </span>
    </a>
    {#if item.unread}
      <button
        class="discovery-icon-button notification-read"
        type="button"
        title="Mark as read"
        aria-label={'Mark as read: ' + item.title}
        disabled={pending || saving}
        onclick={(event) =>
          read(
            item,
            false,
            unread
              ? event.currentTarget
                  .closest('.notification-center')
                  .querySelector('[data-notification-filter="unread"]')
              : event.currentTarget.previousElementSibling,
          )}
      >
        <Icon name="check" size={18} />
      </button>
    {/if}
  </article>
{/snippet}

{#snippet items()}
  {#if error}
    <div class="discovery-error" data-notification-error role="alert">
      {error} <button type="button" class="quiet" onclick={() => retry()}>Retry</button>
    </div>
  {/if}
  {#if pending && !result}
    <Loading kind="rows" count={compact ? 2 : 4} label="Loading notifications" />
  {:else if result}
    {#each groups as group (group.id)}
      <div class="notification-group">
        {#if group.label}<h2>{group.label}</h2>{/if}
        {#each group.items as { item, date, day } (item.id)}
          {@render notice(item, date, day)}
        {/each}
      </div>
    {:else}
      <EmptyState
        {compact}
        icon="bell"
        title={kind
          ? 'No matching notifications.'
          : unread
            ? 'You’re all caught up.'
            : 'No notifications yet.'}
        description={kind
          ? undefined
          : unread
            ? 'New notifications will appear here.'
            : 'Overdue tasks, reminders and updates in shared lists appear here.'}
      >
        {#if kind}
          <button
            type="button"
            class="quiet"
            onclick={() => {
              result = null;
              kind = '';
            }}
          >
            Clear type filter
          </button>
        {/if}
      </EmptyState>
    {/each}
    {#if !compact && result.next_cursor}
      <footer class="discovery-section-footer">
        <button
          class="secondary"
          data-notification-more
          disabled={pending || saving}
          onclick={() => load(true)}
        >
          {pending ? 'Loading…' : 'Load more'}
        </button>
      </footer>
    {/if}
  {/if}
{/snippet}

{#if compact}
  <header class="notification-popover-heading">
    <span class="discovery-mark"><Icon name="bell" size={19} /></span>
    <div>
      <h2>Notifications</h2>
      <p role="status">{unreadLabel}</p>
    </div>
    {@render settingsLink()}
  </header>
  <div data-notification-recent aria-busy={pending || saving}>{@render items()}</div>
  <footer>
    {@render markAll()}
    <a href="/notifications" class="quiet">
      View all notifications <span aria-hidden="true">→</span>
    </a>
  </footer>
{:else}
  <PageHeader
    title="Notifications"
    icon="bell"
    subtitle={unreadLabel}
    class="discovery-heading"
  >
    {#snippet actions()}{@render settingsLink()}{/snippet}
  </PageHeader>
  <section
    class="discovery-page notification-center"
    data-notification-center
    aria-label="Notification inbox"
  >
    <div class="notification-toolbar">
      <div class="notification-filters" role="group" aria-label="Filter notifications">
        {#each ['All', 'Unread'] as label}
          {@const filter = label === 'Unread'}
          <button
            data-notification-filter={label.toLowerCase()}
            class:active={filter === unread}
            disabled={pending || saving}
            aria-pressed={filter === unread}
            onclick={() => {
              if (unread !== filter) {
                result = null;
                unread = filter;
              }
            }}
          >
            {label}
            {#if filter && appState.unread}
              <span class="discovery-count" aria-hidden="true">{appState.unread}</span>
            {/if}
          </button>
        {/each}
      </div>
      <label class="notification-type-filter">
        <span>Type</span>
        <select bind:value={kind} onchange={() => (result = null)} disabled={saving}>
          <option value="">All types</option>
          <option value="due">Overdue tasks</option>
          <option value="reminder">Reminders</option>
          <option value="update">Task updates</option>
        </select>
      </label>
      {@render markAll()}
    </div>
    <div data-notification-items aria-busy={pending || saving}>{@render items()}</div>
  </section>
{/if}
