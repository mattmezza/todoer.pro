<script>
  let { name, size = 20, class: extra = '' } = $props();
</script>

<svg class={'ui-icon ' + extra} width={size} height={size} aria-hidden="true">
  <use href={'/assets/icons.svg#' + name} />
</svg>
