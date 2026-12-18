<script>
  import { untrack } from 'svelte';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import { refresh } from '../state.svelte.js';
  import { addDays, localParts, momentDate, savePlacement } from './placement.js';

  let { entry, today, timezone, initialDate, showPriority = false, onclose } = $props();
  const starting = untrack(() => ({
    date: initialDate || momentDate(entry.schedule.planned) || today,
    time: entry.local_time || '',
    priority: entry.schedule.priority ?? 3,
    duration: entry.duration_minutes ?? undefined,
  }));
  let date = $state(starting.date);
  let time = $state(starting.time);
  let duration = $state(starting.duration);
  let priority = $state(starting.priority);
  let busy = $state(false);
  let error = $state('');
  let overflow = $derived.by(() => {
    if (!time || !duration) return false;
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes + duration > 1440;
  });
  const dateShortcuts = [
    ['+0d', 0, 'Today'],
    ['+1d', 1, 'Tomorrow'],
    ['+2d', 2, 'In two days'],
    ['+3d', 3, 'In three days'],
    ['+1w', 7, 'In one week'],
    ['+2w', 14, 'In two weeks'],
  ];
  const timeShortcuts = [
    ['+0m', 0],
    ['+30m', 30],
    ['+1h', 60],
  ];
  const hours = untrack(() => {
    const { hour } = localParts(timezone);
    return hour < 12 || hour >= 18 ? [9, 11, 12] : [13, 18, 21];
  });
  const hourFormat = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    timeZone: 'UTC',
  });
  const durationShortcuts = [
    ['0m', 0],
    ['15m', 15],
    ['30m', 30],
    ['45m', 45],
    ['1h', 60],
    ['1h 30m', 90],
    ['2h', 120],
    ['3h', 180],
    ['4h', 240],
    ['6h', 360],
    ['8h', 480],
    ['1d', 1440],
  ];

  function chooseTime(minutes) {
    const value = localParts(timezone, new Date(Date.now() + minutes * 60_000));
    date = value.date;
    time = value.time;
  }

  async function save(nextDate) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await savePlacement(
        entry,
        nextDate
          ? {
              date: nextDate,
              time,
              duration_minutes: duration ?? null,
              ...(showPriority && priority !== starting.priority ? { priority } : {}),
            }
          : { date: null },
        timezone,
      );
      onclose();
    } catch (failure) {
      error = failure.message;
      if (failure.status === 409) refresh();
    } finally {
      busy = false;
    }
  }

  function shortcutEdges(node) {
    const update = () => {
      node.classList.toggle('can-scroll-left', node.scrollLeft > 1);
      node.classList.toggle(
        'can-scroll-right',
        node.scrollLeft + node.clientWidth < node.scrollWidth - 1,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(node);
    node.addEventListener('scroll', update, { passive: true });
    return {
      destroy() {
        observer.disconnect();
        node.removeEventListener('scroll', update);
      },
    };
  }
</script>

<Dialog
  title="Plan this task"
  variant="quick-dialog workbench-dialog plan-task-dialog"
  {onclose}
  customHeader
>
  <h2><span class="modal-heading-icon"><Icon name="clock" /></span> Plan this task</h2>
  <button
    class="workbench-dialog-close"
    type="button"
    aria-label="Close"
    onclick={onclose}
  >
    <Icon name="close" />
  </button>
  <h3 class="plan-task-title">
    When will you get “<strong
      class="priority-title"
      data-priority={entry.schedule.priority ?? 3}
    >
      {entry.task.title}
    </strong>” done?
  </h3>
  <form
    onsubmit={(event) => {
      event.preventDefault();
      save(date);
    }}
  >
    <div class="workbench-date-fields">
      <div class="plan-date-field">
        <label>Day<input type="date" name="date" bind:value={date} required /></label>
        <div
          class="plan-date-shortcuts"
          role="group"
          aria-label="Date shortcuts"
          use:shortcutEdges
        >
          {#each dateShortcuts as [label, days, title]}
            <button
              type="button"
              {title}
              onclick={() => (date = addDays(localParts(timezone).date, days))}
            >
              {label}
            </button>
          {/each}
        </div>
      </div>
      <div class="plan-time-field">
        <label>Time (optional)<input type="time" name="time" bind:value={time} /></label>
        <div
          class="plan-time-shortcuts"
          role="group"
          aria-label="Time shortcuts"
          use:shortcutEdges
        >
          {#each timeShortcuts as [label, minutes]}
            <button type="button" onclick={() => chooseTime(minutes)}>{label}</button>
          {/each}
          {#each hours as hour}
            <button
              type="button"
              onclick={() => (time = String(hour).padStart(2, '0') + ':00')}
            >
              {hourFormat.format(new Date(Date.UTC(2020, 0, 1, hour)))}
            </button>
          {/each}
        </div>
      </div>
      <div class="plan-duration-field">
        <label>
          Duration (min)
          <input
            name="duration_minutes"
            aria-label="Duration (minutes, optional)"
            type="number"
            min="0"
            max="5256000"
            step="1"
            inputmode="numeric"
            placeholder="No duration"
            bind:value={duration}
          />
        </label>
        <div
          class="plan-duration-shortcuts"
          role="group"
          aria-label="Duration shortcuts"
          use:shortcutEdges
        >
          {#each durationShortcuts as [label, minutes]}
            <button
              type="button"
              aria-pressed={duration === minutes}
              onclick={() => (duration = minutes)}
            >
              {label}
            </button>
          {/each}
        </div>
        {#if overflow}<p class="plan-duration-overflow muted">
            Continues into the next day.
          </p>{/if}
      </div>
    </div>
    {#if showPriority}
      <label>
        Priority
        <select bind:value={priority}>
          {#each ['Highest', 'High', 'Medium', 'Low', 'Lowest'] as name, rank}
            <option value={rank}>P{rank} · {name}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="workbench-form-actions">
      <button type="button" disabled={busy} onclick={() => save(null)}>
        Remove from plan
      </button>
      <button type="submit" class="primary" disabled={busy}>Save</button>
    </div>
  </form>
</Dialog>
