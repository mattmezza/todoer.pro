<script>
  import { onMount, tick } from 'svelte';
  import PlayfulFlight from './PlayfulFlight.svelte';
  import { shuffleTasks, taskFlight } from './playful-motion.js';

  let bag = shuffleTasks([]);
  let visible = $state([bag.pop(), bag.pop(), bag.pop()]);
  let flyers = $state([]);
  let sequence = 0;
  let fromTop = true;
  let direction = $state();
  let checked = $state(false);
  let tray, top, center, bottom;
  let busy = false;
  let queued = 0;
  let disposed = false;
  let reduced;
  const animations = new Set();

  onMount(() => {
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const timer = setInterval(rotate, 2600);
    const stopMotion = (event) => {
      if (event.matches) for (const animation of animations) animation.cancel();
    };
    reduced.addEventListener('change', stopMotion);
    return () => {
      disposed = true;
      clearInterval(timer);
      reduced.removeEventListener('change', stopMotion);
      for (const animation of animations) animation.cancel();
    };
  });

  function nextTask() {
    if (!bag.length) bag = shuffleTasks(visible);
    return bag.pop();
  }

  function animate(row, frames, timing) {
    const animation = row.animate(frames, timing);
    animations.add(animation);
    const finished = () => animations.delete(animation);
    return animation.finished.then(finished, finished);
  }

  function processQueue() {
    busy = false;
    if (!disposed && queued) {
      queued--;
      check();
    }
  }

  async function check() {
    if (busy) {
      queued++;
      return;
    }
    busy = true;
    checked = true;
    direction = fromTop ? 'top' : 'bottom';
    try {
      await tick();
      if (disposed) return;
      if (!reduced.matches) {
        const rect = center.getBoundingClientRect();
        if (rect.width && rect.height) {
          flyers = [
            ...flyers.slice(-11),
            {
              id: sequence++,
              text: visible[1],
              rect,
              motion: taskFlight(innerWidth),
            },
          ];
        }
        const entering = fromTop ? top : bottom;
        const dy = rect.top - entering.getBoundingClientRect().top;
        await Promise.all([
          animate(
            center,
            [
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: 'translateX(-24px)', filter: 'blur(3px)' },
            ],
            { duration: 110, easing: 'cubic-bezier(.2,.7,.2,1)' },
          ),
          animate(
            entering,
            [
              { opacity: 0.2, transform: 'translateY(0) scale(1)' },
              { opacity: 1, transform: `translateY(${dy}px) scale(1)` },
            ],
            { duration: 110, easing: 'cubic-bezier(.2,.8,.2,1)' },
          ),
        ]);
      }
      if (disposed) return;
      visible = fromTop
        ? [nextTask(), visible[0], visible[2]]
        : [visible[0], visible[2], nextTask()];
      fromTop = !fromTop;
      checked = false;
      if (!reduced.matches) {
        animate(fromTop ? bottom : top, [{ opacity: 0 }, { opacity: 0.2 }], {
          duration: 90,
        });
      }
    } finally {
      processQueue();
    }
  }

  async function rotate() {
    if (
      busy ||
      document.hidden ||
      reduced.matches ||
      tray.matches(':hover,:focus-within') ||
      !tray.getClientRects().length ||
      getComputedStyle(tray).visibility === 'hidden'
    )
      return;
    busy = true;
    try {
      const dy = center.getBoundingClientRect().top - bottom.getBoundingClientRect().top;
      await Promise.all(
        [top, center, bottom].map((row, index) => {
          const opacity = index === 2 ? 1 : index === 1 ? 0.2 : 0;
          return animate(
            row,
            [
              { transform: 'translateY(0)', opacity: index === 1 ? 1 : 0.2 },
              { transform: `translateY(${dy - 2}px)`, opacity, offset: 0.82 },
              { transform: `translateY(${dy}px)`, opacity },
            ],
            { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' },
          );
        }),
      );
      if (!disposed) visible = [visible[1], visible[2], nextTask()];
    } finally {
      processQueue();
    }
  }
</script>

{#snippet text(label)}
  <span class="fun-task-check" aria-hidden="true">✓</span>
  <span class="fun-task-text">{label}</span>
{/snippet}

<div
  class="fun-task-stack"
  role="group"
  aria-label="A little comic relief"
  data-direction={direction}
  bind:this={tray}
>
  <div class="fun-task-row fun-task-top" aria-hidden="true" bind:this={top}>
    {@render text(visible[0])}
  </div>
  <button
    class="fun-task-row fun-task-active"
    class:is-done={checked}
    type="button"
    aria-label={'Just for fun: ' + visible[1]}
    onclick={check}
    bind:this={center}
  >
    {@render text(visible[1])}
  </button>
  <div class="fun-task-row fun-task-bottom" aria-hidden="true" bind:this={bottom}>
    {@render text(visible[2])}
  </div>
</div>
{#each flyers as flyer (flyer.id)}
  <PlayfulFlight
    class="fun-task-row fun-task-active is-done fun-task-flyer"
    rect={flyer.rect}
    flight={flyer.motion}
    onfinish={() => (flyers = flyers.filter(({ id }) => id !== flyer.id))}
  >
    {@render text(flyer.text)}
  </PlayfulFlight>
{/each}
