<script>
  import { onMount } from 'svelte';

  let { rect, flight, class: flyerClass, onfinish, children } = $props();
  let node;

  onMount(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) {
      onfinish();
      return;
    }
    const animation = node.animate(flight.frames, flight.timing);
    let mounted = true;
    const finish = () => {
      if (mounted) onfinish();
    };
    const reduce = (event) => {
      if (event.matches) animation.cancel();
    };
    reduced.addEventListener('change', reduce);
    animation.finished.then(finish, finish);
    return () => {
      mounted = false;
      reduced.removeEventListener('change', reduce);
      animation.cancel();
    };
  });
</script>

<div
  class={flyerClass}
  bind:this={node}
  aria-hidden="true"
  style:left={rect.left + 'px'}
  style:top={rect.top + 'px'}
  style:width={rect.width + 'px'}
  style:height={rect.height + 'px'}
>
  {@render children()}
</div>
