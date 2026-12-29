<script>
  import Icon from '../Icon.svelte';
  import Menu from '../Menu.svelte';

  let { label, value, disabled, children: options } = $props();
  const id = $props.id();
</script>

<div class="field">
  <span>{label}</span>
  <Menu
    {label}
    {disabled}
    aria-describedby={id}
    class="min-w-0"
    triggerClass="secondary w-full"
    panelClass="checklist-options"
  >
    {#snippet trigger()}
      <span {id} class="min-w-0 flex-1 truncate text-left">{value}</span>
      <Icon name="chevron-down" size={16} />
    {/snippet}
    {#snippet children()}
      {@render options()}
    {/snippet}
  </Menu>
</div>
