<script>
  import Icon from './Icon.svelte';
  let { title, icon, subtitle, actions, class: extra = '' } = $props();
</script>

<header class={'page-header ' + extra}>
  <div class="page-caption">
    <span class="page-mark"><Icon name={icon} size={24} /></span>
    <div>
      <h1>{title}</h1>
      {#if subtitle}<p>{subtitle}</p>{/if}
    </div>
  </div>
  {#if actions}<div class="page-actions">{@render actions()}</div>{/if}
</header>
