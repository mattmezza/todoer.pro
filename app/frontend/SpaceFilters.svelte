<script>
  let { spaces, all, link } = $props();
</script>

<nav class="planning-space-filters" aria-label="Filter by space">
  <a href={all} aria-current={!spaces.some((s) => s.selected) ? 'true' : undefined}>
    All spaces
  </a>
  {#each spaces as space (space.id)}
    <a href={link(space.id)} aria-current={space.selected ? 'true' : undefined}>
      @{space.title}
    </a>
  {/each}
</nav>
