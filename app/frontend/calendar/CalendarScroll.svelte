<script>
  import { untrack } from 'svelte';

  let { period, date, view, minuteOffset, continuous, onperiod, onstep, children } =
    $props();
  let vertical = $derived(view === 'month' || view === 'agenda');
  let viewport = $state();
  let handoff;
  let previousView;
  let settleTimer;
  let wheelTimer;

  const markerSelector = '[data-calendar-period]';
  const markerFor = (value) => `[data-calendar-period="${value}"]`;
  const gutter = () => viewport.querySelector('.calendar-corner').offsetWidth;

  function offset(marker) {
    const bounds = viewport.getBoundingClientRect();
    const position = marker.getBoundingClientRect();
    if (vertical)
      return position.top - bounds.top - viewport.clientTop + viewport.scrollTop;
    return (
      position.left - bounds.left - viewport.clientLeft + viewport.scrollLeft - gutter()
    );
  }

  function leftForDate(marker, selectedDate) {
    const start = offset(marker);
    const heading = viewport.querySelector(`[data-calendar-heading="${selectedDate}"]`);
    if (!heading) return start;
    const next = viewport.querySelector(
      `${markerFor(marker.dataset.calendarPeriod)} ~ ${markerSelector}`,
    );
    const space = viewport.clientWidth - gutter();
    const end = next ? offset(next) : viewport.scrollWidth - gutter();
    const columnsBefore = Math.floor((space / heading.offsetWidth - 1) / 2);
    return Math.max(
      start,
      Math.min(end - space, offset(heading) - columnsBefore * heading.offsetWidth),
    );
  }

  $effect(() => {
    if (!viewport) return;
    const selected = period;
    const selectedDate = date;
    const axis = vertical;
    const layout = view;
    untrack(() => {
      clearTimeout(settleTimer);
      const marker = viewport.querySelector(markerFor(selected));
      if (!marker) return;
      if (axis) {
        viewport.scrollTop = offset(marker) + (handoff || 0);
      } else {
        viewport.scrollLeft =
          handoff === undefined
            ? leftForDate(marker, selectedDate)
            : offset(marker) + handoff;
        if (previousView !== layout) viewport.scrollTop = minuteOffset;
      }
      handoff = undefined;
      previousView = layout;
    });
    return () => clearTimeout(settleTimer);
  });

  function settle() {
    if (!continuous) return;
    const position = vertical ? viewport.scrollTop : viewport.scrollLeft;
    const markers = viewport.querySelectorAll(markerSelector);
    const tolerance = 24;
    const leading = [...markers].findLast(
      (marker) => offset(marker) <= position + tolerance,
    );
    if (!leading || leading.dataset.calendarPeriod === period) return;
    // When the outer periods change, keep this period at the same viewport offset.
    const delta = position - offset(leading);
    handoff = Math.abs(delta) <= tolerance ? 0 : delta;
    onperiod(leading.dataset.calendarPeriod);
  }

  function scrolled() {
    if (!continuous) return;
    clearTimeout(settleTimer);
    // Some browsers omit scrollend for wheel or touch gestures.
    settleTimer = setTimeout(settle, 180);
  }

  function scrollEnded() {
    clearTimeout(settleTimer);
    settle();
  }

  function wheelDates(node) {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    function wheel(event) {
      if (
        vertical ||
        !continuous ||
        event.ctrlKey ||
        event.shiftKey ||
        event.deltaX ||
        !event.deltaY ||
        !event.target.closest('.calendar-day-heading, .calendar-corner')
      )
        return;
      event.preventDefault();
      const sameGesture = wheelTimer !== undefined;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => (wheelTimer = undefined), 150);
      if (sameGesture) return;
      const markers = [...node.querySelectorAll(markerSelector)];
      const i = markers.findIndex((marker) => marker.dataset.calendarPeriod === period);
      const next = markers[i + Math.sign(event.deltaY)];
      if (next)
        node.scrollTo({
          left: offset(next),
          behavior: motion.matches ? 'instant' : 'smooth',
        });
    }
    node.addEventListener('wheel', wheel, { passive: false });
    return {
      destroy() {
        clearTimeout(wheelTimer);
        node.removeEventListener('wheel', wheel);
      },
    };
  }

  function keydown(event) {
    if (
      vertical ||
      !continuous ||
      event.target !== viewport ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    onstep(direction);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (the scrollable calendar has keyboard navigation) -->
<div
  class="calendar-shell"
  class:calendar-dates-shell={vertical}
  class:calendar-day-shell={view === 'day'}
  class:calendar-continuous={continuous}
  bind:this={viewport}
  use:wheelDates
  tabindex="0"
  role="region"
  aria-label={vertical ? 'Date periods' : 'Calendar time grid'}
  aria-keyshortcuts={!vertical && continuous ? 'ArrowLeft ArrowRight' : undefined}
  onscroll={scrolled}
  onscrollend={scrollEnded}
  onkeydown={keydown}
>
  {@render children()}
</div>
