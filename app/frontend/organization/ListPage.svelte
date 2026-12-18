<script>
  import { api } from '../api.js';
  import { appState, refresh, refreshSession, toast } from '../state.svelte.js';
  import { confirmAction } from '../tasks/confirmation.svelte.js';
  import TaskList from '../tasks/TaskList.svelte';
  import ActionMenu from './ActionMenu.svelte';
  import EntityForm from './EntityForm.svelte';
  import Export from './Export.svelte';
  import Modal from '../Dialog.svelte';
  import Permissions from './Permissions.svelte';
  import { listColor } from './appearance.js';

  let { id, view = '' } = $props();
  let list = $state(null);
  let error = $state('');
  let actionError = $state('');
  let modal = $state('');
  let busy = $state(false);
  let taskList;
  let destination = $state('');
  let preview = $state(null);
  let acknowledge = $state(false);
  let preferenceKey = $derived(
    'todoer:' + appState.session?.account_id + ':hide-completed',
  );
  let showCompleted = $state(false);
  let favorite = $derived(
    appState.session?.favorites?.some(
      (item) => item.kind === 'list' && item.id === list?.id,
    ),
  );

  $effect(() => {
    try {
      showCompleted = localStorage.getItem(preferenceKey) === 'false';
    } catch {
      showCompleted = false;
    }
  });

  $effect(() => {
    appState.revision;
    const controller = new AbortController();
    const path =
      '/organization/lists/' +
      encodeURIComponent(id) +
      (view === 'move' ? '?move=true' : '');
    error = '';
    api(path, 'GET', undefined, {}, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) list = value;
      })
      .catch((problem) => {
        if (!controller.signal.aborted) error = problem.message;
      });
    return () => controller.abort();
  });

  function toggleCompleted() {
    showCompleted = !showCompleted;
    try {
      localStorage.setItem(preferenceKey, String(!showCompleted));
    } catch {
      // The selected filter still applies in this tab.
    }
  }

  function storageChanged(event) {
    if (event.key === preferenceKey || event.key === null)
      showCompleted = event.newValue === 'false';
  }

  async function listAction(action, message) {
    if (busy) return;
    busy = true;
    actionError = '';
    try {
      await action();
      toast(message);
      refresh();
      void refreshSession().catch(() => {});
    } catch (problem) {
      actionError = problem.message;
    } finally {
      busy = false;
    }
  }

  async function archive(archived) {
    const label = archived ? 'Archive' : 'Restore';
    if (
      !(await confirmAction(
        archived
          ? 'Archive this list? Its tasks and history are preserved.'
          : 'Restore this list so you can edit it again?',
        { title: label + ' list?', acceptLabel: label },
      ))
    )
      return;
    await listAction(
      () =>
        api('/lists/' + encodeURIComponent(list.id), 'PATCH', {
          revision: list.revision,
          archived,
        }),
      archived ? 'List archived.' : 'List restored.',
    );
  }

  function toggleFavorite() {
    return listAction(
      () => api('/favorites', 'PUT', { kind: 'list', id: list.id, favorite: !favorite }),
      favorite ? 'Removed from favorites.' : 'Added to favorites.',
    );
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
    } catch {
      actionError = 'Clipboard unavailable.';
    }
  }

  async function move(event) {
    event.preventDefault();
    if (!destination || busy) return;
    busy = true;
    actionError = '';
    const base = '/lists/' + encodeURIComponent(list.id) + '/workspace-move';
    try {
      const result =
        preview ||
        (await api(base + '/preview', 'POST', { destination_workspace_id: destination }));
      if (!preview && result.audience_broadens) {
        preview = result;
        return;
      }
      await api(base, 'POST', {
        destination_workspace_id: destination,
        list_revision: result.list_revision,
        source_workspace_revision: result.source_workspace_revision,
        destination_workspace_revision: result.destination_workspace_revision,
        policy_hash: result.policy_hash,
        acknowledge_access_change: acknowledge,
      });
      destination = '';
      toast('List moved.');
      refresh();
      void refreshSession().catch(() => {});
    } catch (problem) {
      actionError = problem.message;
    } finally {
      busy = false;
      if (actionError || !destination) {
        preview = null;
        acknowledge = false;
      }
    }
  }
</script>

<svelte:window onstorage={storageChanged} />

{#if error}<p role="alert">{error}</p>{/if}
{#if actionError}<p role="alert">{actionError}</p>{/if}
{#if list}
  {#if list.archive_note}
    <div class="list-archive-banner" role="region" aria-label="Archived list">
      <span title={list.archive_note}>Archived list · read-only</span>
      {#if list.can_restore}<button
          type="button"
          disabled={busy}
          onclick={() => archive(false)}
        >
          Restore list…
        </button>{/if}
    </div>
  {/if}
  <div class="breadcrumbs">
    {#if list.workspace_reference}<a href={'/space/' + list.workspace_reference}>
        @{list.workspace_title}
      </a>{/if}
    {#if view}<a href={'/lists/' + list.reference}>#{list.slug}</a>{:else}<span>
        #{list.slug}
      </span>{/if}
  </div>
  <div class="page-heading">
    <span class="heading-list-color-slot">
      <span
        class="entity-color"
        style:background={listColor(list.color)}
        aria-hidden="true"
      >
        <span class="list-emoji">{list.emoji}</span>
      </span>
    </span>
    <h1>
      {#if view === 'sharing'}List settings
      {:else if view === 'move'}Move #{list.slug}
      {:else if list.can_write}<button
          type="button"
          onclick={() => {
            modal = 'edit';
          }}
        >
          #{list.slug}
        </button>
      {:else}#{list.slug}{/if}
    </h1>
    {#if !view}
      <button
        type="button"
        class="entity-reference"
        title="Copy list reference"
        onclick={() => copy('#' + list.reference, 'Reference copied.')}
      >
        #{list.reference}
      </button>
      <ActionMenu label="List actions">
        {#snippet children(done)}
          {#if list.can_write}<button
              type="button"
              onclick={() => {
                done();
                modal = 'edit';
              }}
            >
              Rename &amp; description…
            </button>{/if}
          <button
            type="button"
            onclick={() => {
              done();
              toggleCompleted();
            }}
          >
            {showCompleted ? 'Hide completed' : 'Show completed'}
          </button>
          <button
            type="button"
            onclick={() => {
              done();
              modal = 'export';
            }}
          >
            Export…
          </button>
          <button
            type="button"
            onclick={() => {
              done();
              copy(
                new URL('/lists/' + list.reference, location.origin).href,
                'Permalink copied.',
              );
            }}
          >
            Copy permalink
          </button>
          {#if list.owner && list.can_write}<a
              href={'/lists/' + list.reference + '/move'}
            >
              Move to space…
            </a>{/if}
          {#if !list.archive_note}<button
              type="button"
              disabled={busy}
              onclick={() => {
                done();
                toggleFavorite();
              }}
            >
              {favorite ? 'Remove from favorites' : 'Add to favorites'}
            </button>{/if}
          <a href={'/lists/' + list.reference + '/sharing'}>List settings…</a>
          <a href={'/review?list=' + list.reference}>Review</a>
          {#if list.can_write}
            <button
              type="button"
              onclick={() => {
                done();
                taskList?.completeList();
              }}
            >
              Mark all tasks complete…
            </button>
            <button
              type="button"
              onclick={() => {
                done();
                taskList?.openArchivedSections();
              }}
            >
              Archived sections…
            </button>
          {/if}
          {#if list.can_archive}<button
              type="button"
              disabled={busy}
              onclick={() => {
                done();
                archive(true);
              }}
            >
              Archive list…
            </button>{/if}
        {/snippet}
      </ActionMenu>
    {/if}
  </div>
  {#if list.description_html}<div class="list-description markdown">
      {@html list.description_html}
    </div>{/if}
  {#if view === 'sharing'}
    {#if list.can_write}
      <button
        class="nav-link min-h-11"
        type="button"
        onclick={() => {
          modal = 'edit';
        }}
      >
        Edit name, description and appearance
      </button>
    {/if}
    {#if list.owner && list.can_write}
      <Permissions kind="list" item={list} />
    {:else}
      <p class="muted">Only space owners can manage sharing.</p>
    {/if}
  {:else if view === 'move'}
    {#if list.move_destinations?.length}
      <form class="entry-form grid gap-3" onsubmit={move}>
        <label for="list-move-destination">Destination workspace</label>
        <select
          id="list-move-destination"
          bind:value={destination}
          required
          disabled={busy}
          onchange={() => {
            preview = null;
            acknowledge = false;
          }}
        >
          <option value="">Choose a space</option>
          {#each list.move_destinations as space (space.id)}<option value={space.id}>
              {space.title}
            </option>{/each}
        </select>
        {#if preview}
          {#if preview.destination_public && !preview.source_public}
            <p>
              Moving this list will let anyone with the public link view its {preview.task_count}
              tasks.
            </p>
          {:else}
            <p>Moving this list will expand access to its {preview.task_count} tasks.</p>
          {/if}
          <label class="flex min-h-11 items-center gap-2">
            <input type="checkbox" bind:checked={acknowledge} required /> I approve granting
            additional access.
          </label>
        {/if}
        <button
          class="primary justify-self-start"
          disabled={busy || !destination || Boolean(preview && !acknowledge)}
        >
          {busy ? 'Moving…' : 'Move'}
        </button>
      </form>
    {:else}<p class="muted">No eligible destination spaces.</p>{/if}
  {:else}
    <TaskList
      bind:this={taskList}
      listId={list.id}
      canWrite={list.can_write}
      {showCompleted}
    />
  {/if}
{:else if !error}
  <p role="status">Loading list…</p>
{/if}

{#if modal === 'edit' && list}
  <Modal
    title="Edit list"
    onclose={() => {
      modal = '';
    }}
  >
    <EntityForm
      kind="list"
      item={list}
      onclose={() => {
        modal = '';
      }}
    />
  </Modal>
{:else if modal === 'export' && list}
  <Export
    kind="list"
    id={list.id}
    onclose={() => {
      modal = '';
    }}
  />
{/if}
