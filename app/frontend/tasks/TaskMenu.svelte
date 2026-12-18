<script>
  import Icon from '../Icon.svelte';
  import Menu from '../Menu.svelte';
  import DeferredForm from '../DeferredForm.svelte';
  import { toast } from '../state.svelte.js';
  import { confirmAction } from '../confirmation.svelte.js';
  import { archiveTask, taskHref, trashTask } from './task-actions.js';
  let {
    task,
    canWrite,
    busy,
    onopen,
    onmove,
    onremove,
    perform,
    children,
    ...attributes
  } = $props();
  let menu;
  let exporting = $state(false);
  export function showAt(event) {
    if (!event.target.closest('dialog')) menu.showAt(event);
  }
  export function keyboard(event) {
    if (!event.target.closest('dialog')) menu.shortcut(event);
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(taskHref(task), location.origin).href);
      toast('Permalink copied.');
    } catch {
      toast('Could not copy the task link.');
    }
  }
</script>

<Menu {...attributes} label={'Actions for ' + task.title} bind:this={menu}>
  <button type="button" data-action="edit" onclick={onopen}>
    <Icon name="panel" /> Open details
  </button>
  <a href={taskHref(task)}><Icon name="open" /> Open full task</a>
  {#if canWrite}
    {@render children?.()}
    {#if onmove}
      <button type="button" data-task-move-open={task.id} onclick={() => onmove(task)}>
        <Icon name="move" /> Move to list or section…
      </button>
    {/if}
  {/if}
  <button type="button" onclick={() => (exporting = true)}>
    <Icon name="download" /> Export…
  </button>
  <button type="button" onclick={copyLink}><Icon name="link" /> Copy permalink</button>
  {#if canWrite}
    <button
      type="button"
      disabled={busy}
      onclick={() => perform(() => archiveTask(task))}
    >
      <Icon name="archive-box" /> Archive task
    </button>
    <button
      type="button"
      data-trash
      disabled={busy}
      onclick={() =>
        perform(() => (onremove ? onremove(task) : trashTask(task, confirmAction)))}
    >
      <Icon name="trash" /> Move to trash…
    </button>
  {/if}
</Menu>
{#if exporting}
  <DeferredForm
    load={() => import('../organization/Export.svelte')}
    loadingLabel="Loading export formats"
    kind="task"
    id={task.id}
    onclose={() => (exporting = false)}
  />
{/if}
