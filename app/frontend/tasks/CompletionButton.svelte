<script>
  import Icon from '../Icon.svelte';

  let { complete, size = 14, ...attributes } = $props();
</script>

<button type="button" data-completion-control aria-pressed={complete} {...attributes}>
  <Icon name="check" {size} />
  <span class="completion-sparks" aria-hidden="true"></span>
</button>
