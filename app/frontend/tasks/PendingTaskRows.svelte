<script>
  import { appState } from '../state.svelte.js';
  let { records } = $props();

  function trackVisibility(node, key) {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !node.closest('[inert]'))
        appState.visibleCaptureRows[key] = true;
      else delete appState.visibleCaptureRows[key];
    });
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
        delete appState.visibleCaptureRows[key];
      },
    };
  }
</script>

{#each records as record (record.key)}
  <div
    class="pending-task"
    data-pending-capture={record.key}
    use:trackVisibility={record.key}
  >
    <span>{record.payload.tasks[0].title}</span>
    <small role="status">
      {appState.online && !record.error ? 'Saving…' : 'Pending sync'}
    </small>
  </div>
{/each}
