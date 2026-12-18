<script>
  import { untrack } from 'svelte';
  import Dialog from '../Dialog.svelte';
  import { api } from '../api.js';
  import { appState, refresh, toast } from '../state.svelte.js';
  import { priorityNames, taskPath } from '../tasks/task-actions.js';
  import { dayLabel } from './dates.js';

  let { date, initialTime, timezone, onclose } = $props();
  let title = $state('');
  let description = $state('');
  let time = $state(untrack(() => initialTime));
  let priority = $state(3);
  let busy = $state(false);
  let error = $state('');
  let captured = $state(null);
  let capturedPriority;
  const key = crypto.randomUUID();

  async function add(event) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    busy = true;
    error = '';
    try {
      if (!captured) {
        capturedPriority = priority;
        [captured] = await api(
          '/capture',
          'POST',
          {
            list_id: appState.session.inbox_id,
            tasks: [{ title: title.trim(), description: description.trim() }],
            metadata: { planned_date: date, priority },
          },
          { 'Idempotency-Key': key },
        );
        refresh();
      }
      if (time || priority !== capturedPriority) {
        await api(`${taskPath(captured.id)}/placement`, 'PUT', {
          revision: captured.revision,
          date,
          time: time || null,
          timezone,
          priority,
        });
        refresh();
      }
      toast('Task added.');
      onclose();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog title={`Add to ${dayLabel(date)}`} onclose={() => !busy && onclose()}>
  <form class="calendar-create" onsubmit={add}>
    <label class="sr-only" for="calendar-task-title">Task title</label>
    <input
      id="calendar-task-title"
      bind:value={title}
      placeholder="What would you like to do?"
      required
      maxlength="500"
      disabled={!!captured || busy}
    />
    <div class="workbench-date-fields">
      <label>
        Time (optional)<input type="time" bind:value={time} disabled={busy} />
      </label>
      <label>
        Priority<select bind:value={priority} disabled={busy}>
          {#each priorityNames as name, rank (name)}<option value={rank}>
              P{rank} · {name}
            </option>{/each}
        </select>
      </label>
    </div>
    <label>
      Description (optional)<textarea
        class="workbench-description"
        rows="2"
        maxlength="100000"
        bind:value={description}
        disabled={!!captured || busy}></textarea>
    </label>
    {#if error}<p role="alert">{error}</p>{/if}
    <button type="submit" class="primary" disabled={busy}>
      {captured ? 'Save plan' : 'Add task'}
    </button>
  </form>
</Dialog>
