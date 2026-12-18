<script>
  import { appState } from '../state.svelte.js';

  const screens = ['/today', '/inbox', '/settings', '/settings/general'];
  const components = {
    cards: () => import('./PlayfulCards.svelte'),
    chase: () => import('./PlayfulChase.svelte'),
    tasks: () => import('./PlayfulTasks.svelte'),
  };
  let animation = $derived(appState.session?.prefs.fun_animation);
  let enabled = $derived(
    appState.session?.prefs.fun_animations && screens.includes(appState.url.pathname),
  );
</script>

{#if enabled}
  {#key animation}
    {#await (components[animation] || components.cards)() then module}
      <module.default />
    {:catch}
      <!-- The settings and task controls remain available if the animation cannot load. -->
    {/await}
  {/key}
{/if}
