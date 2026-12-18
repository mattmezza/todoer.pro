<script>
  import { untrack } from 'svelte';
  import { api } from '../api.js';
  import { refresh, refreshSession, navigate, toast } from '../state.svelte.js';
  import { listColor } from './appearance.js';

  let { kind, item = null, defaultSpace = '', spaces = [], onclose } = $props();
  const initial = untrack(() => ({ item, defaultSpace, spaces }));
  const original = initial.item;
  let title = $state(original?.title || '');
  let description = $state(original?.description || '');
  let workspace = $state(initial.defaultSpace || initial.spaces[0]?.id || '');
  let color = $state(listColor(original?.color));
  let emoji = $state(original?.emoji || '');
  let restricted = $state(false);
  let colorPicked = $state(false);
  let busy = $state(false);
  let error = $state('');
  const id = $props.id();

  $effect(() => {
    if (kind !== 'list' || item || !workspace || colorPicked) return;
    const controller = new AbortController();
    api(
      '/workspaces/' + encodeURIComponent(workspace) + '/list-color-suggestion',
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted && !colorPicked) color = listColor(result.color);
      })
      .catch(() => {});
    return () => controller.abort();
  });

  function hotkey(event) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    const input = { title: title.trim(), description };
    try {
      let destination = '';
      if (item) {
        const collection = kind === 'list' ? 'lists' : 'workspaces';
        await api('/' + collection + '/' + encodeURIComponent(item.id), 'PATCH', {
          revision: original.revision,
          ...input,
          ...(kind === 'list' ? { color, emoji } : {}),
        });
      } else if (kind === 'space') {
        const { space } = await api('/organization/spaces', 'POST', input);
        destination = '/space/' + space.reference;
      } else {
        const list = await api('/lists', 'POST', {
          ...input,
          workspace_id: workspace,
          color,
          emoji,
          restricted,
        });
        destination = '/lists/' + list.reference;
      }
      onclose();
      refresh();
      if (destination) navigate(destination);
      toast(
        item ? 'Changes saved.' : kind === 'list' ? 'List created.' : 'Space created.',
      );
      void refreshSession().catch(() => {});
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }
</script>

<form class="entry-form grid gap-3" onsubmit={save} onkeydown={hotkey}>
  {#if kind === 'list' && !item && !defaultSpace}
    <label for={id + '-space'}>Space</label>
    <select id={id + '-space'} bind:value={workspace} required disabled={busy}>
      {#each spaces as space (space.id)}
        <option value={space.id}>{space.title}</option>
      {/each}
    </select>
  {/if}
  <label for={id + '-title'}>{kind === 'list' ? 'List name' : 'Space name'}</label>
  <!-- svelte-ignore a11y_autofocus (The dialog opens to enter a name.) -->
  <input
    id={id + '-title'}
    name="title"
    autofocus
    value={title}
    oninput={(event) => {
      const cleaned = event.currentTarget.value.replace(
        kind === 'list' ? /^#+/ : /^@+/,
        '',
      );
      title = event.currentTarget.value = cleaned;
    }}
    required
    maxlength="500"
    autocomplete="off"
    disabled={busy}
  />
  <label for={id + '-description'}>Description</label>
  <textarea
    id={id + '-description'}
    name="description"
    bind:value={description}
    rows="3"
    maxlength="100000"
    disabled={busy}></textarea>
  {#if kind === 'list'}
    <div class="flex flex-wrap gap-4">
      <label for={id + '-color'}>
        Color
        <input
          id={id + '-color'}
          type="color"
          bind:value={color}
          oninput={() => {
            colorPicked = true;
          }}
          disabled={busy}
        />
      </label>
      <label for={id + '-emoji'}>
        Emoji (optional)
        <input id={id + '-emoji'} bind:value={emoji} maxlength="32" disabled={busy} />
      </label>
    </div>
    {#if !item && spaces.some((space) => space.id === workspace && space.owner)}
      <label class="flex min-h-11 items-center gap-2">
        <input type="checkbox" bind:checked={restricted} disabled={busy} /> Restrict this list
        to space owners and direct shares
      </label>
    {/if}
  {/if}
  <div class="inline-actions">
    <button type="button" onclick={onclose}>Cancel</button>
    <button
      type="submit"
      class="primary"
      disabled={busy || (kind === 'list' && !item && !workspace)}
    >
      {busy
        ? 'Saving…'
        : item
          ? 'Save'
          : kind === 'list'
            ? 'Create list'
            : 'Create space'}
    </button>
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
</form>
