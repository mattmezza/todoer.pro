<script>
  import DeferredForm from '../DeferredForm.svelte';
  import { api } from '../api.js';
  import { appState, refresh, refreshSession, navigate, toast } from '../state.svelte.js';
  import Icon from '../Icon.svelte';
  import ActionMenu from '../Menu.svelte';
  import EmptyState from '../EmptyState.svelte';
  import Loading from '../Loading.svelte';
  import Export from './Export.svelte';
  import Modal from '../Dialog.svelte';
  import SpaceLifecycle from './SpaceLifecycle.svelte';
  import { listColor } from './appearance.js';

  let { id = '', settings = false } = $props();
  let spaceMenu = $state();
  const cardMenus = {};
  let selectedSpace = $state(null);
  let listsBySpace = $derived.by(() => {
    const grouped = new Map();
    for (const list of appState.session?.lists || []) {
      if (!grouped.has(list.workspace_id)) grouped.set(list.workspace_id, []);
      grouped.get(list.workspace_id).push(list);
    }
    return grouped;
  });
  let data = $state(null);
  let error = $state('');
  let actionError = $state('');
  let showArchivedLists = $state(false);
  let modal = $state('');
  let selection = $state(null);
  let busy = $state(false);
  let dragged = $state('');
  let requestedModal = $derived(appState.url.searchParams.get('add'));
  let showArchived = $derived(appState.url.searchParams.get('archived') === 'true');
  let page = $derived(Math.max(1, Number(appState.url.searchParams.get('page')) || 1));
  let writableSpaces = $derived(
    appState.session?.spaces?.filter((space) => space.writable) || [],
  );
  let space = $derived(data?.space);
  let lists = $derived(data?.lists?.filter((item) => !item.archived) || []);
  let archivedLists = $derived(data?.lists?.filter((item) => item.archived) || []);
  let open = $derived(lists.reduce((total, list) => total + list.open, 0));
  let completed = $derived(lists.reduce((total, list) => total + list.completed, 0));
  let favorite = $derived(
    appState.session?.favorites?.some(
      (item) => item.kind === 'workspace' && item.id === space?.id,
    ),
  );

  $effect(() => {
    appState.revision;
    const url = id
      ? '/organization/spaces/' + encodeURIComponent(id)
      : '/organization/spaces?' + new URLSearchParams({ archived: showArchived, page });
    const request = new AbortController();
    error = '';
    api(url, 'GET', undefined, {}, request.signal)
      .then((result) => {
        if (!request.signal.aborted) data = result;
      })
      .catch((problem) => {
        if (!request.signal.aborted) error = problem.message;
      });
    return () => request.abort();
  });

  $effect(() => {
    if (requestedModal === 'list' || requestedModal === 'space') modal = requestedModal;
  });

  function close() {
    modal = '';
    selectedSpace = null;
    if (requestedModal) {
      const url = new URL(appState.url);
      url.searchParams.delete('add');
      navigate(url.pathname + url.search, true);
    }
  }

  function pagination(next) {
    return '/spaces?' + new URLSearchParams({ page: next, archived: showArchived });
  }

  function lifecycle(item, action) {
    selection = { item, action };
    modal = 'lifecycle';
  }

  async function toggleFavorite() {
    try {
      await api('/favorites', 'PUT', {
        kind: 'workspace',
        id: space.id,
        favorite: !favorite,
      });
      await refreshSession();
    } catch (problem) {
      actionError = problem.message;
    }
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
    } catch {
      actionError = 'Clipboard unavailable.';
    }
  }

  async function reorder(from, to) {
    if (
      !space.owner ||
      space.archived ||
      busy ||
      from < 0 ||
      to < 0 ||
      from >= lists.length ||
      to >= lists.length ||
      from === to
    )
      return;
    const ids = lists.map((item) => item.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    busy = true;
    actionError = '';
    try {
      await api(
        '/workspaces/' + encodeURIComponent(space.id) + '/lists/reorder-visible',
        'POST',
        { revision: space.revision, ids },
      );
      refresh();
      void refreshSession().catch(() => {});
    } catch (problem) {
      actionError = problem.message;
    } finally {
      busy = false;
    }
  }
</script>

{#if error}<p role="alert">{error} <button onclick={refresh}>Retry</button></p>{/if}
{#if actionError}<p role="alert">{actionError}</p>{/if}

{#if !id}
  <div class="spaces-dashboard">
    <header class="spaces-header">
      <div>
        <h1>Spaces</h1>
        <p>Organize related lists and share them from one place.</p>
      </div>
      <div class="spaces-actions">
        {#if writableSpaces.length}
          <button type="button" class="secondary" onclick={() => (modal = 'list')}>
            <Icon name="plus" size={17} /> Add list
          </button>
        {/if}
        {#if data?.can_create}
          <button type="button" class="primary" onclick={() => (modal = 'space')}>
            <Icon name="plus" size={17} /> Add space
          </button>
        {/if}
      </div>
    </header>
    <div class="spaces-toolbar">
      <h2>Your spaces</h2>
      <label class="space-filter">
        <input
          class="toggle"
          type="checkbox"
          checked={showArchived}
          onchange={(event) =>
            navigate(event.currentTarget.checked ? '/spaces?archived=true' : '/spaces')}
        />
        Show archived
      </label>
    </div>
    <section aria-label="Your spaces" class="workspace-rows spaces-grid">
      {#each data?.spaces || [] as item (item.id)}
        {@const preview = listsBySpace.get(item.id) || []}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the menu is also available through its button) -->
        <article
          class="workspace-row space-card"
          data-workspace={item.id}
          oncontextmenu={(event) => cardMenus[item.id]?.showAt(event)}
          onkeydown={(event) => cardMenus[item.id]?.shortcut(event)}
        >
          <header class="space-card-header">
            {@render monogram(item)}
            <div class="space-identity">
              <h3><a href={'/space/' + item.reference}>{item.title}</a></h3>
              <span class="space-handle">@{item.slug}</span>
            </div>
            <ActionMenu
              label={'Actions for ' + item.title}
              bind:this={cardMenus[item.id]}
            >
              {#snippet children(done)}
                {#if item.owner && item.writable}
                  <button
                    type="button"
                    onclick={() => {
                      done();
                      selectedSpace = item;
                      modal = 'edit';
                    }}
                  >
                    <Icon name="edit" /> Edit space…
                  </button>
                  <a href={'/workspaces/' + item.reference + '/settings'}>
                    <Icon name="settings" /> Space settings…
                  </a>
                {/if}
                <button
                  type="button"
                  onclick={() => {
                    done();
                    copy(
                      new URL('/space/' + item.reference, location.origin).href,
                      'Permalink copied.',
                    );
                  }}
                >
                  <Icon name="link" /> Copy permalink
                </button>
                {#if item.owner}
                  <button
                    type="button"
                    onclick={() => {
                      done();
                      lifecycle(item, item.archived ? 'restore' : 'archive');
                    }}
                  >
                    <Icon name={item.archived ? 'arrow-uturn-left' : 'archive-box'} />
                    {item.archived ? 'Restore' : 'Archive'}
                  </button>
                  {#if item.archived}
                    <button
                      type="button"
                      class="danger"
                      onclick={() => {
                        done();
                        lifecycle(item, 'delete');
                      }}
                    >
                      <Icon name="trash" /> Delete…
                    </button>
                  {/if}
                {/if}
              {/snippet}
            </ActionMenu>
          </header>
          {#if item.description_html}
            <div class="space-card-description markdown">
              {@html item.description_html}
            </div>
          {/if}
          {#if item.archived}
            <div class="space-card-body muted">
              <Icon name="archive-box" size={16} /> Archived
            </div>
          {:else}
            <div class="space-card-body">
              <p class="space-list-label">
                {preview.length}
                {preview.length === 1 ? 'list' : 'lists'}
              </p>
              {#if preview.length}
                <ul class="space-list-preview">
                  {#each preview.slice(0, data.spaces.length === 1 ? 9 : 3) as list (list.id)}
                    <li>
                      <a href={'/lists/' + list.reference}>
                        {@render listMark(list)} <span>{list.title}</span>
                      </a>
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="muted">Lists you create here will appear in this space.</p>
              {/if}
            </div>
          {/if}
          <footer class="space-card-footer">
            {#if item.writable}
              <button
                type="button"
                class="quiet"
                aria-label={'Add list to ' + item.title}
                onclick={() => {
                  selectedSpace = item;
                  modal = 'list';
                }}
              >
                <Icon name="plus" size={16} /> Add list
              </button>
            {/if}
            <a href={'/space/' + item.reference} class="space-open-link">
              Open space <Icon name="chevron-down" size={15} />
            </a>
          </footer>
        </article>
      {:else}
        {#if data}<EmptyState
            icon="spaces"
            title="No spaces to show."
            description="Create a space to bring related lists together."
          />{:else if !error}<Loading kind="rows" label="Loading spaces" />{/if}
      {/each}
    </section>
    {#if data && (data.page > 1 || data.has_next)}
      <nav aria-label="Space pages" class="pagination">
        {#if data.page > 1}<a href={pagination(data.page - 1)}>Previous</a>{/if}
        <span>Page {data.page}</span>
        {#if data.has_next}<a href={pagination(data.page + 1)}>Next</a>{/if}
      </nav>
    {/if}
  </div>
{:else if space}
  {#if space.archived}
    <div class="list-archive-banner" role="region" aria-label="Archived space">
      <span>Archived space · read-only</span>
      {#if space.owner}<button type="button" onclick={() => lifecycle(space, 'restore')}>
          Restore space…
        </button>{/if}
    </div>
  {/if}
  <div class="space-detail">
    <div class="breadcrumbs">
      <a href="/spaces">Spaces</a>{#if settings}<a href={'/space/' + space.reference}>
          @{space.slug}
        </a>{/if}
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions (visible menu trigger also supports keyboard use) -->
    <div
      class="page-heading space-overview-heading"
      oncontextmenu={(event) => spaceMenu?.showAt(event)}
      onkeydown={(event) => spaceMenu?.shortcut(event)}
    >
      {@render monogram(space)}
      <h1>{settings ? 'Space settings' : '@' + space.title}</h1>
      {#if !settings}
        <button
          type="button"
          class="entity-reference"
          title="Copy space reference"
          onclick={() => copy('@' + space.reference, 'Reference copied.')}
        >
          @{space.reference}
        </button>
        <ActionMenu label="Space actions" bind:this={spaceMenu}>
          {#snippet children(done)}
            {#if space.owner && space.writable}
              <button
                type="button"
                onclick={() => {
                  done();
                  modal = 'edit';
                }}
              >
                <Icon name="edit" /> Rename &amp; description…
              </button>
              <button
                type="button"
                onclick={() => {
                  done();
                  lifecycle(space, 'archive');
                }}
              >
                <Icon name="archive-box" /> Archive space…
              </button>
            {/if}
            <button
              type="button"
              onclick={() => {
                done();
                modal = 'export';
              }}
            >
              <Icon name="download" /> Export…
            </button>
            <button
              type="button"
              onclick={() => {
                done();
                copy(
                  new URL('/space/' + space.reference, location.origin).href,
                  'Permalink copied.',
                );
              }}
            >
              <Icon name="link" /> Copy permalink
            </button>
            {#if !space.archived}
              <button
                type="button"
                onclick={() => {
                  done();
                  toggleFavorite();
                }}
              >
                <Icon name="star" />
                {favorite ? 'Remove from favorites' : 'Add to favorites'}
              </button>
              <a href={'/workspaces/' + space.reference + '/settings'}>
                <Icon name="settings" /> Space settings…
              </a>
            {/if}
          {/snippet}
        </ActionMenu>
      {/if}
    </div>
    {#if space.description_html}<div class="space-overview-description markdown">
        {@html space.description_html}
      </div>{/if}
    {#if settings}
      {#if space.owner && space.writable}
        <button
          type="button"
          class="nav-link min-h-11"
          onclick={() => {
            modal = 'edit';
          }}
        >
          Rename &amp; description…
        </button>
        <DeferredForm
          load={() => import('./Permissions.svelte')}
          loadingLabel="Loading sharing options"
          kind="workspace"
          item={space}
        />
      {:else}
        <p class="muted">Only space owners can manage access.</p>
      {/if}
    {:else}
      <section class="space-overview-metrics" aria-label="Task overview">
        <dl class="space-summary">
          <div>
            <dt>Lists</dt>
            <dd>{lists.length}</dd>
          </div>
          <div>
            <dt>Open tasks</dt>
            <dd>{open}</dd>
          </div>
          <div>
            <dt>Completed</dt>
            <dd>{completed}</dd>
          </div>
        </dl>
        {#if !space.archived}
          <div class="space-planning-counts">
            <a href={'/today?range=today&spaces=' + space.reference}>
              <strong>{data.planned_today}</strong> planned today
            </a>
            <a href={'/today?range=week&spaces=' + space.reference}>
              <strong>{data.planned_week}</strong> planned this week
            </a>
            <a href={'/review?workspace=' + space.reference}>Review</a>
          </div>
        {/if}
        {#if open + completed}<progress
            class="space-completion-line"
            value={completed}
            max={open + completed}
            aria-label={completed + ' of ' + (open + completed) + ' tasks completed'}
          ></progress>{/if}
      </section>
    {/if}
    <div class="space-lists-heading">
      <h2>Lists</h2>
      <label class="space-filter">
        <input type="checkbox" class="toggle" bind:checked={showArchivedLists} />Show
        archived lists
      </label>
    </div>
    <section class="space-list-grid" aria-label="Lists in this space">
      {#each lists as list, index (list.id)}
        <article
          class="space-list-card"
          style:--list-color={listColor(list.color)}
          draggable={space.owner && space.writable}
          ondragstart={(event) => {
            dragged = list.id;
            event.dataTransfer?.setData('text/plain', list.id);
          }}
          ondragend={() => {
            dragged = '';
          }}
          ondragover={(event) => {
            if (dragged) event.preventDefault();
          }}
          ondrop={(event) => {
            event.preventDefault();
            reorder(
              lists.findIndex((item) => item.id === dragged),
              index,
            );
            dragged = '';
          }}
        >
          <header>
            {@render listMark(list)}
            <h3>
              <a
                href={'/lists/' + list.reference}
                onkeydown={(event) => {
                  if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
                    event.preventDefault();
                    reorder(index, index + (event.key === 'ArrowUp' ? -1 : 1));
                  }
                }}
              >
                #{list.title}
              </a>
            </h3>
          </header>
          {#if list.description_html}<div class="space-list-description markdown">
              {@html list.description_html}
            </div>{/if}
          <div class="space-list-counts">
            <span>{list.open} open</span><span>{list.completed} completed</span>
            {#if list.p0}<span class="space-priority-count" data-priority="0">
                P0 · {list.p0}
              </span>{/if}
            {#if list.p1}<span class="space-priority-count" data-priority="1">
                P1 · {list.p1}
              </span>{/if}
          </div>
          {#if list.open + list.completed}<progress
              value={list.completed}
              max={list.open + list.completed}
              aria-label={'Tasks completed in ' + list.title}
            ></progress>{/if}
          {#if space.owner && space.writable && lists.length > 1}
            <div class="relative z-10 flex gap-2">
              <button
                class="nav-link min-h-11"
                type="button"
                disabled={busy || index === 0}
                aria-label={'Move ' + list.title + ' up'}
                onclick={() => reorder(index, index - 1)}
              >
                ↑
              </button>
              <button
                class="nav-link min-h-11"
                type="button"
                disabled={busy || index === lists.length - 1}
                aria-label={'Move ' + list.title + ' down'}
                onclick={() => reorder(index, index + 1)}
              >
                ↓
              </button>
            </div>
          {/if}
        </article>
      {:else}
        <EmptyState
          compact
          icon="inbox"
          title={space.writable
            ? 'No lists yet.'
            : 'No lists are available to you in this space.'}
        />
      {/each}
      {#if space.writable}
        <button
          type="button"
          class="space-add-list-card"
          onclick={() => {
            modal = 'list';
          }}
        >
          <Icon name="plus" /> Add list
        </button>
      {/if}
    </section>
    {#if showArchivedLists}
      <section class="space-list-grid archived-list-grid" aria-label="Archived lists">
        {#each archivedLists as list (list.id)}
          <article
            class="space-list-card archived-list-card"
            style:--list-color={listColor(list.color)}
          >
            <header>
              {@render listMark(list)}
              <h3><a href={'/lists/' + list.reference}>#{list.title}</a></h3>
            </header>
            {#if list.description_html}<div class="space-list-description markdown">
                {@html list.description_html}
              </div>{/if}
            <p class="archive-card-note">{list.archive_note}</p>
          </article>
        {:else}
          <EmptyState
            compact
            icon="archive-box"
            title="No archived lists in this space."
          />
        {/each}
      </section>
    {/if}
  </div>
{:else if !error}
  <Loading label="Loading space" />
{/if}

{#if modal === 'space' && data?.can_create}
  <Modal title="Add a new space" onclose={close}>
    <DeferredForm
      load={() => import('./EntityForm.svelte')}
      loadingLabel="Loading details"
      kind="space"
      onclose={close}
    />
  </Modal>
{:else if modal === 'list' && (space?.writable || (!id && data))}
  <Modal title="Add a new list" onclose={close}>
    {#if space?.writable || selectedSpace?.writable || writableSpaces.length}
      <DeferredForm
        load={() => import('./EntityForm.svelte')}
        loadingLabel="Loading details"
        kind="list"
        defaultSpace={(space || selectedSpace)?.id}
        spaces={space || selectedSpace ? [space || selectedSpace] : writableSpaces}
        onclose={close}
      />
    {:else}
      <p>Create a space to add lists.</p>
    {/if}
  </Modal>
{:else if modal === 'edit' && (space || selectedSpace)}
  <Modal title="Edit space" onclose={close}>
    <DeferredForm
      load={() => import('./EntityForm.svelte')}
      loadingLabel="Loading details"
      kind="space"
      item={space || selectedSpace}
      onclose={close}
    />
  </Modal>
{:else if modal === 'lifecycle' && selection}
  <SpaceLifecycle space={selection.item} action={selection.action} onclose={close} />
{:else if modal === 'export' && space}
  <Export kind="space" id={space.id} onclose={close} />
{/if}

{#snippet monogram(item)}
  <span class="space-monogram" aria-hidden="true">
    {Array.from(item.title.trim())[0]?.toLocaleUpperCase() || '@'}
  </span>
{/snippet}

{#snippet listMark(list)}
  <span
    class="space-list-mark"
    style:--mark-color={listColor(list.color)}
    aria-hidden="true"
  >
    {list.emoji || '#'}
  </span>
{/snippet}
