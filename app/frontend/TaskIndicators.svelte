<script>
  import Icon from './Icon.svelte';
  let { comments = 0, subtasks = 0, attachments = 0 } = $props();
</script>

{#snippet indicator(count, name, icon)}
  {#if count > 0}
    {@const label = count + ' ' + name + (count === 1 ? '' : 's')}
    <span
      class={'task-row-count task-' + name + '-count'}
      role="img"
      aria-label={label}
      title={label}
    >
      <Icon name={icon} /><span aria-hidden="true">{count}</span>
    </span>
  {/if}
{/snippet}
{#if comments || subtasks || attachments}
  <span class="task-indicators">
    {@render indicator(subtasks, 'subtask', 'subtasks')}
    {@render indicator(comments, 'comment', 'comment')}
    {@render indicator(attachments, 'attachment', 'upload')}
  </span>
{/if}
