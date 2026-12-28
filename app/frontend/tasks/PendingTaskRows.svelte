<script>
  import { appState } from '../state.svelte.js';
  let { records } = $props();
</script>

{#each records as record (record.key)}
  <div class="pending-task">
    <span>{record.payload.tasks[0].title}</span>
    <small role="status">
      {appState.online && !record.error ? 'Saving…' : 'Pending sync'}
    </small>
  </div>
{/each}
