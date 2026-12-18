<script>
  import Icon from '../Icon.svelte';

  let { label, children } = $props();
  let menu;
  let summary;

  function close(event) {
    if (menu?.open && !menu.contains(event.target)) menu.open = false;
  }

  function dismiss(event) {
    if (event.key === 'Escape' && menu?.open) {
      menu.open = false;
      if (menu.contains(document.activeElement)) summary.focus();
    }
  }
</script>

<svelte:window onpointerdown={close} onkeydown={dismiss} />
<details class="entity-menu" bind:this={menu}>
  <summary aria-label={label} bind:this={summary}><Icon name="more" /></summary>
  <div class="menu-items">
    {@render children(() => {
      menu.open = false;
    })}
  </div>
</details>
