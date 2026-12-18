<script>
  import { untrack } from 'svelte';
  import { api } from './api.js';
  import { appState, navigate } from './state.svelte.js';
  import Icon from './Icon.svelte';
  import Loading from './Loading.svelte';
  import EmptyState from './EmptyState.svelte';
  import { momentLabel } from './tasks/task-actions.js';

  let { compact = false } = $props();
  let unread = $state(false),
    result = $state(),
    pending = $state(true),
    error = $state('');
  let request;
  const settings = '/settings/notifications';

  $effect(() => {
    appState.notificationsRevision;
    unread;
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
      if (!controller.signal.aborted) error = e.message;
    } finally {
      if (!controller.signal.aborted) pending = false;
    }
  }

  async function read(item, open = false) {
    if (pending) return;
    pending = true;
    error = '';
    try {
      if (!item || item.unread) {
        await api('/notifications/read', 'POST', {
          through: result.latest_id,
          id: item?.id,
        });
        appState.notificationsRevision++;
      }
      if (open) navigate('/tasks/' + encodeURIComponent(item.task_reference));
    } catch (e) {
      error = e.message;
    } finally {
      pending = false;
    }
  }
</script>

{#snippet markAll()}
  <button
    type="button"
    data-notification-read-all
    disabled={pending || !result?.unread}
    onclick={() => read()}
  >
    Mark all as read
  </button>
{/snippet}

{#snippet items()}
  {#if error}<p data-notification-error role="alert">
      {error} <button onclick={() => load()}>Retry</button>
    </p>{/if}
  {#if pending && !result}
    <Loading kind="rows" count={compact ? 2 : 4} label="Loading notifications" />
  {:else if result}
    {#each result.items as item (item.id)}
      <article class="notification-item" class:unread={item.unread}>
        <a
          href={'/tasks/' + encodeURIComponent(item.task_reference)}
          onclick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            read(item, true);
          }}
        >
          <Icon
            name={item.kind === 'due'
              ? 'clock'
              : item.kind === 'reminder'
                ? 'bell'
                : 'edit'}
          />
          <span class="notification-text">
            <small>
              {item.kind === 'due'
                ? 'Overdue'
                : item.kind === 'reminder'
                  ? 'Reminder'
                  : (item.actor_name || 'Someone') + ' updated a task'}
            </small>
            <strong class="priority-title" data-priority={item.priority}>
              {item.title}
            </strong>
            {#if item.planned || item.due}
              <span class="notification-meta">
                {#if item.planned}Planned {momentLabel(item.planned)}{/if}
                {#if item.planned && item.due}
                  ·
                {/if}
                {#if item.due}Due {momentLabel(item.due)}{/if}
              </span>
            {/if}
            <span class="notification-meta">
              {item.list_title} · {new Date(item.created_at * 1000).toLocaleString()}
            </span>
          </span>
        </a>
        {#if item.unread}
          <button
            class="notification-read"
            type="button"
            title="Mark as read"
            aria-label={'Mark as read: ' + item.title}
            disabled={pending}
            onclick={() => read(item)}
          >
            <Icon name="check" />
          </button>
        {/if}
      </article>
    {:else}
      <EmptyState
        {compact}
        icon="bell"
        title={unread ? 'You’re all caught up.' : 'No notifications yet.'}
        description={unread
          ? 'New notifications will appear here.'
          : 'Overdue tasks, scheduled reminders, and changes by others in shared lists appear here.'}
      />
    {/each}
    {#if !compact && result.next_cursor}<button
        class="secondary"
        data-notification-more
        disabled={pending}
        onclick={() => load(true)}
      >
        Load more
      </button>{/if}
  {/if}
{/snippet}

{#if compact}
  <header>
    <h2>Notifications</h2>
    <a href={settings} aria-label="Notification settings"><Icon name="settings" /></a>
  </header>
  <div data-notification-recent aria-busy={pending}>{@render items()}</div>
  <footer>
    {@render markAll()}<a href="/notifications">
      View all notifications <span aria-hidden="true">→</span>
    </a>
  </footer>
{:else}
  <header class="planning-welcome">
    <h1>Notifications</h1>
    <p class="planning-intro">Reminders and updates, all in one place.</p>
  </header>
  <section class="notification-center" data-notification-center>
    <div class="notification-toolbar">
      <div role="group" aria-label="Filter notifications">
        {#each ['All', 'Unread'] as label}
          {@const filter = label === 'Unread'}
          <button
            data-notification-filter={label.toLowerCase()}
            class:active={filter === unread}
            disabled={pending}
            aria-pressed={filter === unread}
            onclick={() => {
              if (unread !== filter) {
                result = null;
                unread = filter;
              }
            }}
          >
            {label}
          </button>
        {/each}
      </div>
      {@render markAll()}
      <a href={settings} aria-label="Notification settings">
        <Icon name="settings" /> Settings
      </a>
    </div>
    <div data-notification-items aria-busy={pending}>{@render items()}</div>
  </section>
{/if}
