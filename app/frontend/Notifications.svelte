<script>
  import { onMount } from 'svelte';
  import { api } from './api.js';
  import { navigate } from './state.svelte.js';
  let { compact = false, onread } = $props();
  let unread = $state(false),
    result = $state(),
    pending = $state(false),
    error = $state('');
  async function load(append = false) {
    pending = true;
    error = '';
    try {
      const value = await api(
        '/notifications?unread=' +
          unread +
          '&limit=' +
          (compact ? 5 : 25) +
          (append ? '&before=' + result.next_cursor : ''),
      );
      result = append ? { ...value, items: [...result.items, ...value.items] } : value;
    } catch (e) {
      error = e.message;
    } finally {
      pending = false;
    }
  }
  async function read(item) {
    pending = true;
    try {
      await api('/notifications/read', 'POST', {
        through: result.latest_id,
        id: item?.id,
      });
      onread?.();
      if (item) navigate('/tasks/' + item.task_reference);
      else await load();
    } catch (e) {
      error = e.message;
    } finally {
      pending = false;
    }
  }
  onMount(() => {
    load();
  });
</script>

{#if compact}<h2>Notifications</h2>{:else}<header class="planning-welcome">
    <h1>Notifications</h1>
  </header>{/if}
<div class="spa-filters">
  <button
    disabled={pending}
    aria-pressed={unread}
    onclick={() => {
      unread = !unread;
      load();
    }}
  >
    {unread ? 'Show all' : 'Unread only'}
  </button>
  <button disabled={pending || !result?.unread} onclick={() => read()}>
    Mark all as read
  </button>
</div>
{#if error}<p role="alert">{error} <button onclick={() => load()}>Retry</button></p>{/if}
{#if pending && !result}<p role="status">
    <span class="loading-spinner"></span> Loading notifications…
  </p>{/if}
{#if result}
  {#each result.items as item (item.id)}
    <button
      class="w-full text-left py-3 border-b border-current/15"
      disabled={pending}
      onclick={() => read(item)}
    >
      <span class:font-bold={item.unread}>{item.title}</span>
      <small class="muted block">
        {item.list_title} · {item.kind} · {new Date(
          item.created_at * 1000,
        ).toLocaleString()}
      </small>
    </button>
  {:else}<p class="muted">You’re all caught up.</p>{/each}
  {#if !compact && result.next_cursor}<button
      disabled={pending}
      onclick={() => load(true)}
    >
      Load more
    </button>{/if}
{/if}
{#if compact}<a class="block mt-4" href="/notifications">All notifications</a>{/if}
