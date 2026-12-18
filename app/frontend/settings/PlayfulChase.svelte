<script>
  import { onMount } from 'svelte';
  import { welcomeChase } from '../../assets/welcome-chase.js';

  let { messageTop } = $props();
  let enabled = $state(false);
  let phase = $state('chase');
  let complete = $state(false);
  let height = $state(128);
  let scene;

  onMount(() => {
    const desktop = matchMedia(
      '(min-width: 1024px) and (pointer: fine), (min-width: 1024px) and (pointer: none)',
    );
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => (enabled = desktop.matches && !reduced.matches);
    desktop.addEventListener('change', sync);
    reduced.addEventListener('change', sync);
    sync();
    return () => {
      desktop.removeEventListener('change', sync);
      reduced.removeEventListener('change', sync);
    };
  });

  function paint(canvas) {
    phase = 'chase';
    complete = false;
    const renderer = welcomeChase(canvas, {
      onphase(next, checked) {
        phase = next;
        complete = checked;
      },
      onheight(next) {
        height = next;
      },
      messageTop: () => messageTop?.(),
    });
    scene = renderer;
    return {
      destroy() {
        scene = undefined;
        renderer.remove();
      },
    };
  }

  export async function finish() {
    if (enabled) await scene?.finish();
  }
</script>

{#if enabled}
  <canvas
    class="welcome-chase"
    aria-hidden="true"
    data-phase={phase}
    data-complete={String(complete)}
    style:height={height + 'px'}
    use:paint
  ></canvas>
{/if}
