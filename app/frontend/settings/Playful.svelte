<script>
  import { appState } from '../state.svelte.js';

  $effect(() => {
    const prefs = appState.session?.prefs;
    const allowed = ['/today', '/inbox', '/settings', '/settings/general'].includes(
      appState.url.pathname,
    );
    const animation = prefs?.fun_animation;
    if (!allowed || !prefs?.fun_animations) return;

    let active = true;
    let dispose;
    import('../../assets/task-play.js')
      .then(({ mountPlayfulAnimation }) => {
        if (active) dispose = mountPlayfulAnimation(animation);
      })
      .catch(() => {});
    return () => {
      active = false;
      dispose?.();
    };
  });
</script>
