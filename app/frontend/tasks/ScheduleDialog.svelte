<script>
  import { formKeys } from '../forms.js';
  import FormActions from '../FormActions.svelte';
  import { untrack } from 'svelte';
  import { api } from '../api.js';
  import { refresh, appState, toast } from '../state.svelte.js';
  import Dialog from '../Dialog.svelte';
  import Icon from '../Icon.svelte';
  import RecurrenceScheduleField from './RecurrenceScheduleField.svelte';
  import { taskPath, priorityNames } from './task-actions.js';

  let { task, initial, field: section = 'Planning', canWrite = true, onclose } = $props();
  const base = untrack(() => initial);
  const zone = untrack(() => appState.session?.prefs?.timezone || 'UTC');
  const date = (moment) => moment?.date || moment?.local?.slice(0, 10) || '';
  const time = (moment) => moment?.local?.slice(11, 16) || '';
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
  let scheduleOn = $state('due');
  let firstDate = $state(date(base.schedule.due) || date(base.schedule.planned));
  let firstTime = $state(time(base.schedule.due));
  let end = $state('');
  let limit = $state();
  let timezone = $state(base.schedule.due?.timezone || zone);
  let busy = $state(false);
  let error = $state('');
  let showRepeat = $state(untrack(() => section === 'Repeat'));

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
        start_local:
          scheduleOn !== 'planned' && firstTime
            ? `${firstDate}T${firstTime}:00`
            : firstDate,
        timezone: timezone.trim(),
        schedule_on: scheduleOn,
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

<Dialog
  title={section === 'Repeat' ? 'Repeat this task' : section}
  variant="task-schedule-dialog"
  {onclose}
>
  {#if section !== 'Repeat'}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
    <form onkeydown={formKeys} class="entry-form" onsubmit={save} data-schedule-form>
      {#if section === 'Planning' || section === 'Planned'}
        {@render momentInputs('Planned', planned)}
      {/if}
      {#if section === 'Planning' || section === 'Due'}
        {@render momentInputs('Due', due)}
      {/if}
      {#if section === 'Planning' || section === 'Duration'}
        <div class="task-schedule-fields">
          {#if section === 'Planning'}
            <label>
              Priority
              <select bind:value={priority} disabled={!canWrite}>
                <option value="">No priority</option>
                {#each priorityNames as name, index (name)}
                  <option value={index}>P{index} · {name}</option>
                {/each}
              </select>
            </label>
          {/if}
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
      {/if}
      {#if section === 'Planning' || section === 'Reminders'}
        {#if section === 'Planning'}<h3>Reminders</h3>{/if}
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
        {/if}
      {/if}
      {#if canWrite}
        <FormActions {busy} oncancel={onclose} submitLabel="Save planning" />
      {/if}
    </form>
  {/if}
  {#if canWrite && !task.parent_id && (section === 'Repeat' || section === 'Planning')}
    {#if section === 'Planning'}
      <button
        type="button"
        class="add-action"
        onclick={() => {
          showRepeat = !showRepeat;
        }}
        aria-expanded={showRepeat}
      >
        <Icon name="repeat" /> Repeat this task
      </button>
    {/if}
    {#if showRepeat}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Keyboard submit) -->
      <form onkeydown={formKeys} class="entry-form" onsubmit={repeat}>
        <RecurrenceScheduleField bind:value={scheduleOn} disabled={busy} />
        <div class="task-schedule-fields repeat-rule">
          <label>
            Repeat rule<select bind:value={rule}>
              <option value="daily">Daily interval</option>
              <option value="weekdays">Selected weekdays</option>
              <option value="completion_relative">After completion</option>
            </select>
          </label>
          {#if rule !== 'weekdays'}
            <label>
              Interval (days)<input
                type="number"
                min="1"
                required
                bind:value={interval}
              />
            </label>
          {/if}
        </div>
        {#if rule === 'weekdays'}
          <fieldset class="repeat-weekdays">
            <legend>Weekdays</legend>
            {#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as day, index (day)}
              <label>
                <input type="checkbox" value={index + 1} bind:group={weekdays} />
                {day}
              </label>
            {/each}
          </fieldset>
        {/if}
        <div class="task-schedule-fields">
          <label>
            First occurrence<input type="date" bind:value={firstDate} required />
          </label>
          {#if scheduleOn !== 'planned'}
            <label>Due time (optional)<input type="time" bind:value={firstTime} /></label>
          {/if}
        </div>
        <label>Time zone<input bind:value={timezone} required /></label>
        <div class="task-schedule-fields">
          <label>End date<input type="date" bind:value={end} /></label>
          <label>
            Occurrence count<input type="number" min="1" bind:value={limit} />
          </label>
        </div>
        <FormActions
          {busy}
          oncancel={onclose}
          submitLabel="Start recurring series"
          busyLabel="Starting…"
        />
      </form>
    {/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</Dialog>
