<script>
  import { dateLabel, dayLabel, dayNumber } from './dates.js';

  let {
    view,
    dates,
    range,
    today,
    dropDate,
    groups,
    onopen,
    ondragover,
    ondrop,
    eventCard,
    addButton,
  } = $props();
</script>

{#if view === 'agenda'}
  <div class="calendar-agenda">
    {#each dates as date (date)}
      <!-- svelte-ignore a11y_no_static_element_interactions (the task menu also offers date selection) -->
      <section
        class:is-today={date === today}
        class:drop-target={dropDate === date}
        data-calendar-date={date}
        ondragover={(event) => ondragover(event, date)}
        ondrop={(event) => ondrop(event, date)}
      >
        <header>
          <button
            type="button"
            onclick={() => onopen(date)}
            aria-current={date === today ? 'date' : undefined}
          >
            {dayLabel(date)}
          </button>
        </header>
        <div>
          {#each groups.get(date) || [] as entry (entry.task.id)}
            {@render eventCard(entry, { agenda: true })}
          {/each}
          {@render addButton(date)}
        </div>
      </section>
    {/each}
  </div>
{:else}
  <div class="calendar-month-board">
    {#each dates.slice(0, 7) as date (date)}
      <div class="calendar-month-weekday">
        {dateLabel(date, { weekday: 'short' })}
      </div>
    {/each}
    {#each dates as date (date)}
      {@const cards = groups.get(date) || []}
      <!-- svelte-ignore a11y_no_static_element_interactions (the planning button offers an equivalent action) -->
      <div
        class="calendar-month-day"
        class:outside-month={date < range.from || date > range.to}
        class:is-today={date === today}
        class:drop-target={dropDate === date}
        data-calendar-date={date}
        ondragover={(event) => ondragover(event, date)}
        ondrop={(event) => ondrop(event, date)}
      >
        <button
          type="button"
          class="calendar-month-date"
          aria-label={dayLabel(date)}
          aria-describedby={cards.length
            ? `month-count-${range.from}-${date}`
            : undefined}
          aria-current={date === today ? 'date' : undefined}
          onclick={() => onopen(date)}
        >
          <span>{dayNumber(date)}</span>
          {#if cards.length}<span
              class="calendar-month-count"
              id={`month-count-${range.from}-${date}`}
            >
              {cards.length}<span class="sr-only">
                {cards.length === 1 ? ' task' : ' tasks'}
              </span>
            </span>{/if}
        </button>
        {#each cards.slice(0, 3) as entry (entry.task.id)}
          {@render eventCard(entry, { month: true })}
        {/each}
        {#if cards.length > 3}<button
            type="button"
            class="calendar-more"
            onclick={() => onopen(date)}
          >
            +{cards.length - 3} more
          </button>{/if}
        {@render addButton(date)}
      </div>
    {/each}
  </div>
{/if}
