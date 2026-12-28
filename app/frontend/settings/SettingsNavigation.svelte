<script>
  import Icon from '../Icon.svelte';
  import { settingsLinks } from './screens.js';

  let { path } = $props();
  const navPath = $derived(path === '/settings/general' ? '/settings' : path);
  const withinAI = $derived(path === '/settings/ai' || path.startsWith('/settings/ai/'));
  const aiSettings = settingsLinks.filter(([url]) => url.startsWith('settings/ai/'));
</script>

{#snippet link([url, label, icon], nested = false)}
  <a
    href={'/' + url}
    class="nav-link"
    class:active={navPath === '/' + url}
    class:nav-sub-link={nested}
    aria-current={navPath === '/' + url ? 'page' : undefined}
    title={label}
  >
    <Icon name={icon} /><span class="nav-caption">{label}</span>
  </a>
{/snippet}

<nav aria-label="Settings" class="settings-navigation">
  {#each settingsLinks as item (item[0])}
    {@const url = item[0]}
    {#if url === 'settings/ai' && withinAI}
      <div role="group" aria-label="AI">
        {@render link(item)}
        {#each aiSettings as child (child[0])}
          {@render link(child, true)}
        {/each}
      </div>
    {:else if !url.startsWith('settings/ai/') || (url.endsWith('/tools') && !withinAI)}
      {@render link(item)}
    {/if}
  {/each}
</nav>
