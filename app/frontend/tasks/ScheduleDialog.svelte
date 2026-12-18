<script>
  import { untrack } from 'svelte';
  import { api } from '../api.js';
  import { refresh, appState, toast } from '../state.svelte.js';
  import Icon from '../Icon.svelte';
  import { taskPath, priorityNames } from './task-actions.js';

  let { task, initial, canWrite = true, onclose } = $props();
  const uid = $props.id();
  let dialog = $state();
  const base = untrack(() => initial);
  const zone = untrack(() => appState.session?.prefs?.timezone || 'UTC');
  const date = (moment) => moment?.date || moment?.local?.slice(0, 10) || '';
  const time = (moment) => moment?.local?.slice(11, 16) || '';
  const local = (value) => (value.length === 16 ? value + ':00' : value);
  const field = (moment) => ({
    date: date(moment),
    time: time(moment),
    timezone: moment?.timezone || zone,
  });
  const moment = (value) =>
    !value.date
      ? null
      : value.time
        ? {
            kind: 'timed',
            local: `${value.date}T${value.time}:00`,
            timezone: value.timezone.trim(),
          }
        : { kind: 'date', date: value.date };

  let planned = $state(field(base.schedule.planned));
  let due = $state(field(base.schedule.due));
  let reminders = $state(
    base.schedule.reminders.map((reminder) => ({
      id: crypto.randomUUID(),
      channel: reminder.channel,
      ...field(reminder.at),
    })),
  );
  let priority = $state(base.schedule.priority ?? '');
  let duration = $state(base.duration_minutes ?? '');
  let rule = $state('daily');
  let interval = $state(1);
  let weekdays = $state([]);
  let start = $state(base.schedule.due?.local?.slice(0, 16) || '');
  let end = $state('');
  let limit = $state();
  let timezone = $state(base.schedule.due?.timezone || zone);
  let busy = $state(false);
  let error = $state('');
  let showRepeat = $state(false);

  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  async function save(event) {
    event.preventDefault();
    if (!canWrite || busy) return;
    busy = true;
    error = '';
    try {
      await api(`${taskPath(task.id)}/schedule`, 'PUT', {
        revision: base.task_revision,
        schedule: {
          planned: moment(planned),
          due: moment(due),
          priority: priority === '' ? null : Number(priority),
          reminders: reminders.map((reminder) => ({
            channel: reminder.channel,
            at: moment(reminder),
          })),
        },
        duration_minutes: duration === '' || duration == null ? null : Number(duration),
      });
      refresh();
      onclose();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }

  async function repeat(event) {
    event.preventDefault();
    if (!canWrite || busy) return;
    busy = true;
    error = '';
    try {
      const spec = {
        rule:
          rule === 'weekdays'
            ? { kind: rule, days: weekdays }
            : rule === 'daily'
              ? { kind: rule, interval_days: interval }
              : { kind: rule, days: interval },
        start_local: local(start),
        timezone: timezone.trim(),
        end_date: end || null,
        count: limit || null,
      };
      await api(`${taskPath(task.id)}/series`, 'POST', {
        revision: base.task_revision,
        spec,
      });
      toast('Recurring series started.');
      refresh();
      onclose();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

{#snippet momentInputs(label, value, required = false)}
  <fieldset class="task-schedule-fields">
    <legend>{label}</legend>
    <label>
      {label} date<input
        type="date"
        bind:value={value.date}
        {required}
        disabled={!canWrite}
      />
    </label>
    <label>
      {label} time<input
        type="time"
        bind:value={value.time}
        disabled={!canWrite || !value.date}
      />
    </label>
    {#if value.date && value.time}
      <label>
        {label} time zone<input
          bind:value={value.timezone}
          required
          disabled={!canWrite}
        />
      </label>
    {/if}
    {#if canWrite && value.date && !required}
      <button
        type="button"
        class="min-h-11"
        onclick={() => {
          value.date = '';
          value.time = '';
        }}
      >
        Clear {label.toLowerCase()}
      </button>
    {/if}
  </fieldset>
{/snippet}

<dialog
  bind:this={dialog}
  class="task-schedule-dialog"
  aria-labelledby={`${uid}-heading`}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
>
  <div class="section-heading">
    <h2 id={`${uid}-heading`}>Planning</h2>
    <button type="button" class="min-h-11" aria-label="Close planning" onclick={onclose}>
      <Icon name="close" />
    </button>
  </div>
  <form class="entry-form" onsubmit={save} data-schedule-form>
    {@render momentInputs('Planned', planned)}
    {@render momentInputs('Due', due)}
    <div class="task-schedule-fields">
      <label>
        Priority
        <select bind:value={priority} disabled={!canWrite}>
          <option value="">No priority</option>
          {#each priorityNames as name, index}<option value={index}>
              P{index} · {name}
            </option>{/each}
        </select>
      </label>
      <label>
        Duration (minutes)<input
          type="number"
          min="0"
          max="5256000"
          bind:value={duration}
          disabled={!canWrite}
        />
      </label>
    </div>
    <h3>Reminders</h3>
    {#each reminders as reminder, index (reminder.id)}
      <div class="task-reminder">
        <label>
          Reminder channel
          <select bind:value={reminder.channel} disabled={!canWrite}>
            <option value="email">Email</option><option value="push">Push</option>
          </select>
        </label>
        {@render momentInputs('Reminder', reminder, true)}
        {#if canWrite}<button
            type="button"
            class="min-h-11"
            onclick={() => {
              reminders.splice(index, 1);
            }}
          >
            Remove reminder
          </button>{/if}
      </div>
    {/each}
    {#if canWrite}
      <button
        class="add-action"
        type="button"
        onclick={() => {
          reminders.push({ id: crypto.randomUUID(), channel: 'email', ...field() });
        }}
      >
        <Icon name="plus" /> Add reminder
      </button>
      <div class="inline-actions">
        <button type="button" onclick={onclose}>Cancel</button>
        <button type="submit" class="primary" disabled={busy}>Save planning</button>
      </div>
    {/if}
  </form>
  {#if canWrite && !task.parent_id}
    <button
      type="button"
      class="add-action"
      onclick={() => {
        showRepeat = !showRepeat;
      }}
      aria-expanded={showRepeat}
    >
      Repeat task
    </button>
    {#if showRepeat}
      <form class="entry-form" onsubmit={repeat}>
        <label>
          Repeat rule<select bind:value={rule}>
            <option value="daily">Daily interval</option><option value="weekdays">
              On selected weekdays
            </option><option value="completion_relative">Days after completion</option>
          </select>
        </label>
        {#if rule === 'weekdays'}
          <fieldset>
            <legend>Weekdays</legend>
            {#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as day, index (day)}
              <label>
                <input type="checkbox" value={index + 1} bind:group={weekdays} />
                {day}
              </label>
            {/each}
          </fieldset>
        {:else}<label>
            Interval in days<input type="number" min="1" required bind:value={interval} />
          </label>{/if}
        <label>
          First occurrence<input type="datetime-local" bind:value={start} required />
        </label>
        <label>Time zone<input bind:value={timezone} required /></label>
        <label>End date<input type="date" bind:value={end} /></label>
        <label>Occurrence count<input type="number" min="1" bind:value={limit} /></label>
        <button type="submit" class="primary" disabled={busy}>
          Start recurring series
        </button>
      </form>
    {/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</dialog>
