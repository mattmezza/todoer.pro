<script>
  import Icon from './Icon.svelte';
  let { spaces, all, link } = $props();
</script>

<nav class="planning-space-filters stream-filters" aria-label="Filter by space">
  <a href={all} aria-current={!spaces.some((s) => s.selected) ? 'true' : undefined}>
    <Icon name="spaces" size={15} /> All spaces
  </a>
  {#each spaces as space (space.id)}
    <a href={link(space.id)} aria-current={space.selected ? 'true' : undefined}>
      @{space.title}
    </a>
  {/each}
</nav>
