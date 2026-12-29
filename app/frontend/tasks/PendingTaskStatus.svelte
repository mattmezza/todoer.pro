<script>
  import Icon from '../Icon.svelte';
  import { appState } from '../state.svelte.js';

  let { pending, class: menuClass, triggerClass = '' } = $props();
  let label = $derived(appState.online && !pending.error ? 'Saving…' : 'Pending sync');
</script>

<div class={menuClass}>
  <span
    class={`menu-trigger pending-task-status ${triggerClass}`}
    role="status"
    title={label}
  >
    <Icon name="clock" size={17} />
    <span class="sr-only">{label}</span>
  </span>
</div>
