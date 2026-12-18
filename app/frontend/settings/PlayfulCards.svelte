<script>
  import { onDestroy } from 'svelte';
  import PlayfulFlight from './PlayfulFlight.svelte';
  import { cardFlight } from './playful-motion.js';

  let card;
  let checked = $state(false);
  let flyers = $state([]);
  let timer;
  let replacement;
  let sequence = 0;

  onDestroy(() => {
    clearTimeout(timer);
    replacement?.cancel();
  });

  function check() {
    if (checked) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    checked = true;
    timer = setTimeout(
      () => {
        if (!reduced.matches) {
          flyers.push({
            id: sequence++,
            rect: card.getBoundingClientRect(),
            motion: cardFlight(),
          });
          replacement?.cancel();
          replacement = card.animate(
            [
              { opacity: 0, transform: 'translateY(12px) scale(.85)' },
              { opacity: 1, transform: 'translateY(0) scale(1)' },
            ],
            {
              duration: 240,
              delay: 60,
              fill: 'backwards',
              easing: 'cubic-bezier(.2,.8,.2,1)',
            },
          );
        }
        checked = false;
      },
      reduced.matches ? 220 : 110,
    );
  }
</script>

{#snippet marks()}
  <span class="play-check">✓</span>
  <span class="play-line"></span>
  <span class="play-line short"></span>
{/snippet}

<button
  class="task-play"
  class:is-checked={checked}
  type="button"
  aria-label="Playfully check off a little task"
  onclick={check}
>
  <span class="play-card play-card-back" aria-hidden="true"></span>
  <span class="play-card" bind:this={card} aria-hidden="true">{@render marks()}</span>
</button>
{#each flyers as flyer (flyer.id)}
  <PlayfulFlight
    class="play-card task-flyer"
    rect={flyer.rect}
    flight={flyer.motion}
    onfinish={() => (flyers = flyers.filter(({ id }) => id !== flyer.id))}
  >
    {@render marks()}
  </PlayfulFlight>
{/each}
