<script>
  import { api } from '../api.js';
  import { refresh, refreshSession, navigate, toast } from '../state.svelte.js';
  import Modal from '../Dialog.svelte';

  let { space, action, onclose } = $props();
  let confirmation = $state('');
  let busy = $state(false);
  let error = $state('');
  const labels = { archive: 'Archive', restore: 'Restore', delete: 'Delete' };
  let label = $derived(labels[action]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      await api('/workspaces/' + encodeURIComponent(space.id) + '/lifecycle', 'POST', {
        action,
        revision: space.revision,
        confirmation: action === 'delete' ? confirmation : null,
      });
      onclose();
      if (action === 'delete' && location.pathname !== '/spaces') navigate('/spaces');
      refresh();
      void refreshSession().catch(() => {});
      toast(
        action === 'archive'
          ? 'Space archived.'
          : action === 'restore'
            ? 'Space restored.'
            : 'Space deleted.',
      );
    } catch (problem) {
      error = problem.message;
    } finally {
      busy = false;
    }
  }
</script>

<Modal title={label + ' space?'} {onclose}>
  <form class="entry-form" onsubmit={submit}>
    {#if action === 'archive'}
      <p>
        Archive {space.title} and make its lists read-only. You can restore it from Spaces.
      </p>
    {:else if action === 'restore'}
      <p>Restore {space.title} and make its active lists editable again.</p>
    {:else}
      <label>
        Type {space.title} to confirm deletion
        <input bind:value={confirmation} required />
      </label>
    {/if}
    <div class="inline-actions">
      <button type="button" onclick={onclose}>Cancel</button>
      <button
        class:danger={action !== 'restore'}
        class="primary"
        disabled={busy || (action === 'delete' && confirmation !== space.title)}
      >
        {label}
      </button>
    </div>
    {#if error}<p role="alert">{error}</p>{/if}
  </form>
</Modal>
