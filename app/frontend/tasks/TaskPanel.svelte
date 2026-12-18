<script>
  import { onMount } from 'svelte';
  import Icon from '../Icon.svelte';

  let {
    children,
    header,
    navigation,
    onclose,
    loading = false,
    docked = false,
  } = $props();
  let dismiss;
  let gesture;
  let offset = $state(0);
  const compact = window.matchMedia('(max-width: 640px)');

  onMount(() => {
    const source = document.activeElement;
    if (compact.matches || source?.matches(':focus-visible'))
      dismiss.focus({ preventScroll: true });
    return () => {
      if (
        source?.isConnected &&
        dismiss?.closest('aside')?.contains(document.activeElement)
      ) {
        source.focus({ preventScroll: true });
      }
    };
  });

  function start(e) {
    gesture =
      compact.matches &&
      e.touches.length === 1 &&
      !e.target.closest('button,a,input,select,textarea')
        ? e.touches[0]
        : null;
    offset = 0;
  }
  function move(e) {
    if (!gesture) return;
    const dx = e.touches[0].clientX - gesture.clientX;
    if (
      e.touches.length !== 1 ||
      Math.abs(e.touches[0].clientY - gesture.clientY) > Math.max(10, dx)
    ) {
      reset();
      return;
    }
    offset = Math.max(0, dx);
  }
  function reset() {
    gesture = null;
    offset = 0;
  }
  function end() {
    if (offset > Math.min(90, innerWidth * 0.22)) onclose();
    reset();
  }
</script>

<aside
  class="planning-detail-panel task-panel"
  class:task-settings-docked={docked}
  class:dragging={offset > 0}
  style:translate={offset ? offset + 'px' : undefined}
  aria-label="Task details"
  aria-busy={loading}
>
  <div class="planning-detail-content">
    <!-- svelte-ignore a11y_no_static_element_interactions (Swipe duplicates the close button) -->
    <header
      class="task-panel-header"
      ontouchstart={start}
      ontouchmove={move}
      ontouchend={end}
      ontouchcancel={reset}
    >
      <div class="planning-detail-toolbar">
        {@render header?.()}
        <button
          bind:this={dismiss}
          type="button"
          class="planning-detail-dismiss"
          aria-label="Close task details"
          onclick={onclose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      {@render navigation?.()}
    </header>
    {@render children()}
  </div>
</aside>
