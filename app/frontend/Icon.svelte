<script>
  let { name, size = 20 } = $props();
</script>

<svg class="ui-icon" width={size} height={size} aria-hidden="true">
  <use href={'/assets/icons.svg#' + name} />
</svg>
