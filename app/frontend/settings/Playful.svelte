<script>
  import { appState } from '../state.svelte.js';

  const screens = ['/today', '/inbox', '/settings', '/settings/general'];
  function load(animation) {
    if (animation === 'chase')
      return import('./PlayfulChase.svelte').then((module) => module.default);
    return import('./playful-animations.js').then(({ Cards, Tasks }) =>
      animation === 'tasks' ? Tasks : Cards,
    );
  }
  let animation = $derived(appState.session?.prefs.fun_animation);
  let enabled = $derived(
    appState.session?.prefs.fun_animations && screens.includes(appState.url.pathname),
  );
</script>

{#if enabled}
  {#key animation}
    {#await load(animation) then Animation}
      <Animation />
    {:catch}
      <!-- The settings and task controls remain available if the animation cannot load. -->
    {/await}
  {/key}
{/if}
