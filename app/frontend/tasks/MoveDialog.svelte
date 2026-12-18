<script>
  import { untrack } from 'svelte';
  import { api } from '../api.js';
  import Icon from '../Icon.svelte';
  import { refresh, appState, toast } from '../state.svelte.js';
  import { applyBulk, previewTaskMove, taskPath } from './task-actions.js';

  let { task, section, sourceList, mode = 'task', onclose, onmoved } = $props();
  const uid = $props.id();
  let dialog = $state();
  let listId = $state(
    untrack(() => (mode === 'section' ? '' : task?.list_id || sourceList || '')),
  );
  let sectionId = $state(untrack(() => task?.section_id || ''));
  let sections = $state([]);
  let parent = $state('');
  let parentOptions = $state([]);
  let audience = $state();
  let acknowledged = $state(false);
  let busy = $state(false);
  let error = $state('');
  let sectionMove = $derived(mode === 'section' || mode === 'section-tasks');
  let candidates = $derived(
    (appState.session?.lists || []).filter(
      (list) => list.writable && (mode !== 'section' || list.id !== sourceList),
    ),
  );
  let title = $derived(
    mode === 'section'
      ? 'Move section to list'
      : mode === 'section-tasks'
        ? 'Move all tasks in section'
        : mode === 'parent'
          ? 'Move to parent'
          : 'Move task and sub-tasks',
  );

  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  $effect(() => {
    const id = listId;
    if (!id || mode === 'parent' || mode === 'section') return;
    const controller = new AbortController();
    api(
      `/lists/${encodeURIComponent(id)}/sections`,
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((value) => {
        sections = value;
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      });
    return () => controller.abort();
  });

  $effect(() => {
    if (mode !== 'parent') return;
    const controller = new AbortController();
    api(
      `/lists/${encodeURIComponent(task.list_id)}/tasks`,
      'GET',
      undefined,
      {},
      controller.signal,
    )
      .then((tasks) => {
        const excluded = new Set([task.id]);
        const byParent = Map.groupBy(tasks, (item) => item.parent_id);
        for (const id of excluded) {
          for (const item of byParent.get(id) || []) excluded.add(item.id);
        }
        parentOptions = tasks.filter((item) => !excluded.has(item.id));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) error = failure.message;
      });
    return () => controller.abort();
  });

  function clearPreview() {
    audience = undefined;
    acknowledged = false;
    error = '';
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (mode === 'parent') {
        await api(`${taskPath(task.id)}/reparent`, 'POST', {
          revision: task.revision,
          parent_id: parent || null,
        });
      } else if (sectionMove) {
        const base = `/sections/${encodeURIComponent(section.id)}${mode === 'section-tasks' ? '/tasks' : ''}/move`;
        const body = { destination_list_id: listId };
        if (mode === 'section-tasks') body.destination_section_id = sectionId || null;
        if (!audience) {
          audience = await api(`${base}/preview`, 'POST', body);
          return;
        }
        if (mode === 'section') {
          body.section_revision = audience.section_revision;
          body.source_list_revision = audience.source_list_revision;
          body.destination_list_revision = audience.destination_list_revision;
        }
        await api(base, 'POST', {
          ...body,
          policy_hash: audience.policy_hash,
          acknowledge_access_change: acknowledged,
        });
      } else {
        if (!audience && listId !== task.list_id) {
          audience = await api(
            `${taskPath(task.id)}/move-preview?destination=${encodeURIComponent(listId)}`,
          );
          return;
        }
        const preview = await previewTaskMove(task, listId, sectionId, acknowledged);
        if (
          audience &&
          JSON.stringify(preview.steps[0].access_change) !== JSON.stringify(audience)
        ) {
          clearPreview();
          throw Error('Access changed. Review the destination again before moving.');
        }
        await applyBulk(preview);
      }
      toast(sectionMove ? 'Section updated.' : 'Task moved.');
      refresh();
      onmoved?.(listId);
      onclose();
    } catch (failure) {
      if (failure.status === 409) clearPreview();
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="task-move-dialog entry-form"
  aria-labelledby={`${uid}-heading`}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
>
  <div class="section-heading">
    <h2 id={`${uid}-heading`}>{title}</h2>
    <button
      type="button"
      class="icon-button min-h-11"
      aria-label="Close move dialog"
      onclick={onclose}
    >
      <Icon name="close" />
    </button>
  </div>
  <form class="entry-form" data-move-form onsubmit={submit}>
    {#if mode === 'parent'}
      <label>
        Parent task
        <select bind:value={parent} disabled={busy}>
          <option value="">No parent (top-level task)</option>
          {#each parentOptions as option (option.id)}<option value={option.id}>
              {option.title}
            </option>{/each}
        </select>
      </label>
    {:else}
      <label>
        Destination list
        <select
          bind:value={listId}
          onchange={() => {
            sectionId = '';
            sections = [];
            clearPreview();
          }}
          required
          disabled={busy}
        >
          <option value="" disabled>Choose a list</option>
          {#each candidates as option (option.id)}<option value={option.id}>
              {option.title}
            </option>{/each}
          {#if appState.session?.inbox_id && !sectionMove && !candidates.some(({ id }) => id === appState.session.inbox_id)}
            <option value={appState.session.inbox_id}>Inbox</option>
          {/if}
        </select>
      </label>
      {#if mode !== 'section'}
        <label>
          Destination section
          <select bind:value={sectionId} onchange={clearPreview} disabled={busy}>
            <option value="">No section</option>
            {#each sections as option (option.id)}
              {#if mode !== 'section-tasks' || option.id !== section.id}<option
                  value={option.id}
                >
                  {option.title}
                </option>{/if}
            {/each}
          </select>
        </label>
      {/if}
      {#if audience}
        <p data-move-audience role="status">
          {#if sectionMove}{audience.affected_task_count} tasks affected.
          {/if}
          {audience.destination_members}
          {audience.destination_members === 1 ? 'member has' : 'members have'} access to the
          destination.
          {#if audience.added_members}
            {audience.added_members} will gain access.
          {/if}
          {#if audience.destination_public}
            Anyone with the public link can view the destination.
          {/if}
        </p>
        {#if audience.audience_broadens}
          <label>
            <input type="checkbox" bind:checked={acknowledged} /> I approve the change in access
          </label>
        {/if}
      {/if}
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="inline-actions">
      <button type="button" onclick={onclose}>Cancel</button>
      <button
        type="submit"
        class="primary"
        disabled={busy ||
          (mode !== 'parent' && !listId) ||
          (audience?.audience_broadens && !acknowledged)}
      >
        {busy
          ? 'Working…'
          : !audience &&
              (sectionMove || (task && listId !== task.list_id)) &&
              mode !== 'parent'
            ? 'Preview move'
            : 'Move'}
      </button>
    </div>
  </form>
</dialog>
